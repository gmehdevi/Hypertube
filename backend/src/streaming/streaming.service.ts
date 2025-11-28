import { Injectable, Logger } from '@nestjs/common';  // ← this was missing
import { Response } from 'express';
import { Movie } from '../movies/entities/movie.entity';
import { TorrentService } from '../torrent/torrent.service';
import { SubtitlesService } from '../subtitles/subtitles.service';

@Injectable()
export class StreamingService {
  private readonly logger = new Logger(StreamingService.name);

  constructor(
    private readonly torrentService: TorrentService,
    private readonly subs: SubtitlesService,
  ) {}

  async stream(movie: Movie, res: Response, range?: string, preferredLang?: string) {
    const torrentVersion = await this.torrentService.ping();

    // TODO: replace this with real torrent logic
    this.logger.log(
      `Streaming requested movie=${movie.id} title="${movie.title}" storage=${
        movie.storagePath || 'n/a'
      } torrents=${movie.torrents?.length || 0} subtitles=${
        movie.subtitleLanguages?.join(', ') || 'none'
      } preferredLang=${preferredLang || 'n/a'} range=${range || 'full'} client=${torrentVersion}`,
    );

    return res.status(501).json({
      message: 'Streaming is not implemented yet.',
      movieId: movie.id,
      title: movie.title,
      storagePath: movie.storagePath || null,
      torrents: movie.torrents || [],
      subtitles: movie.subtitleLanguages || [],
      preferredLang: preferredLang || null,
      range: range || null,
      torrentClientVersion: torrentVersion,
    });
  }

  async logTorrentFiles(hash: string) {
    if (!hash) {
      this.logger.warn('logTorrentFiles called without a torrent hash');
      return [];
    }
    const files = await this.torrentService.getFilesByHash(hash);
    this.logger.log(
      `qBittorrent files for hash=${hash}: count=${files?.length || 0} sample=${JSON.stringify(
        files?.slice(0, 3),
      )}`,
    );
    return files;
  }
}
