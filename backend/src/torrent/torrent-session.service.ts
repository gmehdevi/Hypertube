import { Injectable, Logger } from '@nestjs/common';
import { TorrentService } from './torrent.service';

interface TorrentSessionEntry {
  movieId: string;
  users: Set<string>;
  count: number;
}

@Injectable()
export class TorrentSessionService {
  private readonly logger = new Logger(TorrentSessionService.name);
  private readonly activity = new Map<string, TorrentSessionEntry>();
  private readonly userActiveHash = new Map<string, string>();

  constructor(private readonly torrents: TorrentService) {}

  /**
   * Mark a torrent as actively used by a given user for a movie. This will
   * ensure the torrent exists in qBittorrent and resume it when the first
   * viewer arrives. Called by /v1/movies/:id/torrent-activity (POST).
   */
  async activateForUser(
    movieId: string,
    userId: string,
    magnetOrUrl: string,
  ): Promise<string> {
    this.logger.debug(
      `activateForUser: movieId=${movieId} userId=${userId} magnetOrUrl=${magnetOrUrl.slice(
        0,
        80,
      )}...`,
    );
    const hash = await this.torrents.addTorrent(magnetOrUrl);
    if (!hash) {
      this.logger.error(
        `activateForUser: addTorrent returned null for movieId=${movieId} userId=${userId}`,
      );
      throw new Error('Unable to determine torrent hash when activating activity');
    }

    const previousHash = this.userActiveHash.get(userId);
    if (previousHash && previousHash !== hash) {
      await this.deactivateForUser(userId, previousHash);
    }

    let entry = this.activity.get(hash);
    if (!entry) {
      entry = {
        movieId,
        users: new Set<string>(),
        count: 0,
      };
      this.activity.set(hash, entry);
    }

    if (!entry.users.has(userId)) {
      entry.users.add(userId);
      entry.count += 1;
      this.logger.debug(
        `Torrent activity: activate hash=${hash} movie=${movieId} user=${userId} count=${entry.count}`,
      );
    } else {
      this.logger.debug(
        `Torrent activity: user=${userId} already active for hash=${hash}; count=${entry.count}`,
      );
    }

    if (entry.count === 1) {
      await this.torrents.resumeTorrent(hash).catch((err: any) => {
        this.logger.debug(
          `Torrent activity: resumeTorrent failed hash=${hash}: ${err?.message || err}`,
        );
      });
    }

    this.userActiveHash.set(userId, hash);

    return hash;
  }

  /**
   * Mark that a user is no longer actively using a torrent. When the last
   * user leaves, the torrent is paused in qBittorrent.
   * Called by /v1/movies/:id/torrent-activity/:hash (DELETE).
   */
  async deactivateForUser(userId: string, hash: string): Promise<void> {
    const entry = this.activity.get(hash);
    if (!entry) {
      return;
    }

    if (entry.users.has(userId)) {
      entry.users.delete(userId);
      entry.count = Math.max(0, entry.count - 1);
      this.logger.debug(
        `Torrent activity: deactivate hash=${hash} user=${userId} count=${entry.count}`,
      );
    }

    if (this.userActiveHash.get(userId) === hash) {
      this.userActiveHash.delete(userId);
    }

    if (entry.count === 0) {
      this.activity.delete(hash);
      try {
        await this.torrents.pauseTorrent(hash);
      } catch (err: any) {
        this.logger.debug(
          `Torrent activity: pauseTorrent failed hash=${hash}: ${err?.message || err}`,
        );
      }
    }
  }

  /**
   * Return the currently active torrent hash for a user and a given movie,
   * if any. Used by /v1/movies/:id/stream to reuse an already-started torrent.
   */
  getActiveHashForUserAndMovie(userId: string, movieId: string): string | null {
    const hash = this.userActiveHash.get(userId);
    if (!hash) return null;
    const entry = this.activity.get(hash);
    if (!entry || entry.movieId !== movieId) return null;
    return hash;
  }
}
