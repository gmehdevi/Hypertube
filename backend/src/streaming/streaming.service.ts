import { Injectable, Logger } from '@nestjs/common';
import { Response } from 'express';
import * as fs from 'fs';
import * as path from 'path';
import { spawn } from 'child_process';
import { Movie } from '../movies/entities/movie.entity';
import { TorrentService } from '../torrent/torrent.service';

@Injectable()
export class StreamingService {
  private readonly logger = new Logger(StreamingService.name);

  constructor(
    private readonly torrentService: TorrentService,
  ) {}

  async stream(
    movie: Movie,
    res: Response,
    range?: string,
    preferredLang?: string,
    torrentIndex?: number,
    existingHash?: string,
  ) {
    const torrentVersion = await this.torrentService.ping().catch(() => null);

    this.logger.log(
      `Streaming requested movie=${movie.id} title="${movie.title}" storage=${
        movie.storagePath || 'n/a'
      } torrents=${movie.torrents?.length || 0} subtitles=${
        movie.subtitleLanguages?.join(', ') || 'none'
      } preferredLang=${preferredLang || 'n/a'} range=${range || 'full'} client=${
        torrentVersion || 'unknown'
      }`,
    );

    const selectedTorrent = this.selectTorrent(movie, torrentIndex);
    if (selectedTorrent) {
      this.logger.log(
        `Selected torrent movie=${movie.id} source=${selectedTorrent.source} type=${selectedTorrent.type} ` +
          `url=${selectedTorrent.url || selectedTorrent.magnet?.slice(0, 80) || 'n/a'} seeds=${
            selectedTorrent.seeds ?? 'n/a'
          }`,
      );
    } else {
      this.logger.warn(`No torrent available for movie=${movie.id}`);
      return res.status(404).json({ message: 'No torrent available for this movie.' });
    }

    let hash: string | null = existingHash || null;
    let createdByStream = false;

    if (!hash) {
      const torrentUrlOrMagnet = selectedTorrent.magnet || selectedTorrent.url;
      if (!torrentUrlOrMagnet) {
        this.logger.warn(
          `Selected torrent has no magnet/url movie=${movie.id} source=${selectedTorrent.source}`,
        );
        return res.status(502).json({ message: 'Unable to start torrent download.' });
      }

      try {
        hash = await this.torrentService.addTorrent(torrentUrlOrMagnet);
        if (hash) {
          createdByStream = true;
          await this.torrentService.resumeTorrent(hash).catch((err: any) => {
            this.logger.debug(
              `StreamingService: resumeTorrent failed hash=${hash}: ${err?.message || err}`,
            );
          });
        }
      } catch (err: any) {
        this.logger.error(
          `Failed to add torrent for movie=${movie.id}: ${err?.message || String(err)}`,
        );
        return res.status(502).json({ message: 'Failed to add torrent for streaming.' });
      }
    }

    if (!hash) {
      this.logger.error(`Torrent client did not return a hash for movie=${movie.id}`);
      return res.status(502).json({ message: 'Torrent client error.' });
    }

    let filePath: string | null = null;
    try {
      this.logger.debug(
        `StreamingService: waiting for playable file movie=${movie.id} hash=${hash}`,
      );
      filePath = await this.torrentService.waitForPlayableFile(hash);
    } catch (err: any) {
      this.logger.error(
        `Error while waiting for playable file movie=${movie.id} hash=${hash}: ${
          err?.message || String(err)
        }`,
      );
    }

    if (!filePath) {
      this.logger.warn(
        `StreamingService: no playable file after waiting movie=${movie.id} hash=${hash}`,
      );
      return res
        .status(504)
        .json({ message: 'Timed out while waiting for torrent to become playable.' });
    }

    // Even for "native" formats like .mp4, go through FFmpeg so that we always
    // produce a streamable, fragmented MP4 the browser can parse while the
    // torrent is still downloading.
    //
    // When the torrent was started via the torrent-activity API, we let
    // TorrentSessionService decide when to stop it. If we created the torrent
    // ad-hoc here (fallback scenario), we pause it when the stream closes.
    if (hash && createdByStream) {
      res.on('close', () => {
        this.torrentService.pauseTorrent(hash as string).catch((err: any) => {
          this.logger.debug(
            `StreamingService: pauseTorrent failed hash=${hash}: ${err?.message || err}`,
          );
        });
      });
    }
    return this.streamTranscoded(filePath, res);
  }

  private selectTorrent(movie: Movie, preferredIndex?: number) {
    if (!movie.torrents?.length) return null;

    const list = movie.torrents;

    if (
      typeof preferredIndex === 'number' &&
      Number.isInteger(preferredIndex) &&
      preferredIndex >= 0 &&
      preferredIndex < list.length
    ) {
      return list[preferredIndex];
    }

    const ranked = list
      .map((torrent) => ({ torrent, score: this.scoreTorrent(torrent) }))
      .sort((a, b) => b.score - a.score);
    return ranked[0]?.torrent ?? null;
  }

  private scoreTorrent(torrent: NonNullable<Movie['torrents']>[number]) {
    let score = 0;
    if (torrent.source?.toLowerCase().includes('archive')) score += 5;
    // Prefer real torrent/magnet sources over plain HTTP links.
    if (torrent.type === 'torrent') score += 4;
    if (torrent.quality?.includes('1080')) score += 2;
    if (torrent.quality?.includes('720')) score += 1;
    if (typeof torrent.seeds === 'number') {
      score += Math.min(3, Math.log10(torrent.seeds + 1));
    }
    if (torrent.sizeBytes) {
      score += Math.min(2, Math.log10(torrent.sizeBytes / (1024 * 1024) + 1));
    }
    return score;
  }

  private streamTranscoded(filePath: string, res: Response) {
    this.logger.log(
      `Starting FFmpeg transcode for movieFile=${path.basename(filePath)}`,
    );

    const args = [
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      filePath,
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-c:a',
      'aac',
      '-movflags',
      'frag_keyframe+empty_moov',
      '-f',
      'mp4',
      'pipe:1',
    ];

    const ff = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });

    let ended = false;

    const cleanup = () => {
      if (ended) return;
      ended = true;
      if (ff.exitCode === null) {
        ff.kill('SIGKILL');
      }
    };

    res.on('close', cleanup);

    ff.stderr.on('data', (chunk) => {
      this.logger.debug(`ffmpeg: ${chunk}`);
    });

    ff.on('error', (err) => {
      this.logger.error(
        `Failed to start ffmpeg for ${filePath}: ${err?.message || String(err)}`,
      );
      cleanup();
      if (!res.headersSent) {
        res.status(500).end();
      } else {
        res.end();
      }
    });

    ff.on('exit', (code) => {
      this.logger.log(
        `FFmpeg process exited for ${filePath} with code=${code}`,
      );
      cleanup();
      if (!res.writableEnded) {
        res.end();
      }
    });

    res.writeHead(200, {
      'Content-Type': 'video/mp4',
      'Transfer-Encoding': 'chunked',
    });

    ff.stdout.pipe(res);
  }
}
