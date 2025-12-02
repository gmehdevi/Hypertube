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
    const selectedTorrent = this.selectTorrent(movie);
    if (selectedTorrent) {
      this.logger.log(
        `Selected torrent movie=${movie.id} source=${selectedTorrent.source} type=${selectedTorrent.type} ` +
          `url=${selectedTorrent.url || selectedTorrent.magnet?.slice(0, 80) || 'n/a'} seeds=${selectedTorrent.seeds ?? 'n/a'}`,
      );
    } else {
      this.logger.warn(`No torrent available for movie=${movie.id}`);
    }

    return res.status(501).json({
      message: 'Streaming is not implemented yet.',
      movieId: movie.id,
      title: movie.title,
      storagePath: movie.storagePath || null,
      torrents: movie.torrents || [],
      selectedTorrent: selectedTorrent || null,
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

  private selectTorrent(movie: Movie) {
    if (!movie.torrents?.length) return null;
    const ranked = movie.torrents
      .map((torrent) => ({ torrent, score: this.scoreTorrent(torrent) }))
      .sort((a, b) => b.score - a.score);
    return ranked[0]?.torrent ?? null;
  }

  private scoreTorrent(torrent: Movie['torrents'][number]) {
    let score = 0;
    if (torrent.source?.toLowerCase().includes('archive')) score += 5;
    if (torrent.type === 'http') score += 4;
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
}
