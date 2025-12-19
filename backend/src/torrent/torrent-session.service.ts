import { Injectable } from '@nestjs/common';
import { TorrentService } from './torrent.service';

interface TorrentSessionEntry {
  viewers: Set<string>;
  count: number;
}

@Injectable()
export class TorrentSessionService {
  private readonly activity = new Map<string, TorrentSessionEntry>();
  private readonly userMovieActiveHash = new Map<string, string>();

  constructor(private readonly torrents: TorrentService) {}

  private makeKey(userId: string, movieId: string): string {
    return `${userId}::${movieId}`;
  }

  /**
   * Mark a torrent as actively used by a given user for a movie. This will
   * ensure the torrent exists in qBittorrent and resume it when the first
   * viewer arrives. Called by /v1/movies/:id/torrent-activity (POST).
   */
  async activateForUser(
    movieId: string,
    userId: string,
    magnetOrUrl: string,
  ): Promise<string | null> {
    const key = this.makeKey(userId, movieId);
    let hash: string | null = null;
    try {
      hash = await this.torrents.addTorrent(magnetOrUrl);
    } catch {
      // Treat add failures as "no usable torrent" for this activation
      // instead of surfacing a 5xx error to the client.
      return null;
    }
    if (!hash) {
      // qBittorrent accepted the add request but we could not resolve
      // the hash (e.g. the torrent is not yet visible via /torrents/info).
      // Let the caller handle this as "no torrent sources".
      return null;
    }

    const previousHash = this.userMovieActiveHash.get(key);
    if (previousHash && previousHash !== hash) {
      await this.deactivateForUser(userId, movieId, previousHash);
    }

    let entry = this.activity.get(hash);
    if (!entry) {
      entry = {
        viewers: new Set<string>(),
        count: 0,
      };
      this.activity.set(hash, entry);
    }

    if (!entry.viewers.has(key)) {
      entry.viewers.add(key);
      entry.count += 1;
    }

    if (entry.count === 1) {
      await this.torrents.resumeTorrent(hash).catch(() => {
        // ignore resume errors; activity map still tracks intent
      });
    }

    this.userMovieActiveHash.set(key, hash);

    return hash;
  }

  /**
   * Mark that a user is no longer actively using a torrent. When the last
   * user leaves, the torrent is paused in qBittorrent.
   * Called by /v1/movies/:id/torrent-activity/:hash (DELETE).
   */
  async deactivateForUser(userId: string, movieId: string, hash: string): Promise<boolean> {
    const key = this.makeKey(userId, movieId);
    const entry = this.activity.get(hash);
    if (!entry) {
      return false;
    }

    if (entry.viewers.has(key)) {
      entry.viewers.delete(key);
      entry.count = Math.max(0, entry.count - 1);
    }

    if (this.userMovieActiveHash.get(key) === hash) {
      this.userMovieActiveHash.delete(key);
    }

    if (entry.count === 0) {
      this.activity.delete(hash);
      try {
        await this.torrents.pauseTorrent(hash);
      } catch (err: any) {
      }
      return true;
    }

    return false;
  }

  /**
   * Return the currently active torrent hash for a user and a given movie,
   * if any. Used by /v1/movies/:id/stream to reuse an already-started torrent.
   */
  getActiveHashForUserAndMovie(userId: string, movieId: string): string | null {
    const key = this.makeKey(userId, movieId);
    const hash = this.userMovieActiveHash.get(key);
    return hash || null;
  }
}
