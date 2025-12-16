import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as TorrentSearchApi from 'torrent-search-api';
import type { Torrent } from 'torrent-search-api';
import { Movie } from './entities/movie.entity';
import {
  ArchiveFile,
  fetchArchiveFiles,
  searchArchiveDocs,
  isArchiveMovieId,
  archiveIdentifierFromId,
} from './archive.provider';

type TorrentSource = 'archive' | 'torrentsearch';
type MovieTorrent = NonNullable<Movie['torrents']>[number];

@Injectable()
export class MovieTorrentsService {
  private readonly logger = new Logger(MovieTorrentsService.name);
  private readonly useArchiveCatalog = true;
  private readonly torrentSources: TorrentSource[];
  private readonly archiveCollections: string[];

  constructor(private readonly config: ConfigService) {
    const enableTmdb = this.config.get<boolean>('ENABLE_TMDB');
    const enableTorrentSearchEnv = this.config.get<boolean>('ENABLE_TORRENTSEARCH');

    // By default, allow torrent-search-api only when TMDb-backed
    // catalog entries are enabled. This keeps production deployments
    // that disable TMDb firmly on Internet Archive–only torrents.
    const enableTorrentSearch =
      enableTorrentSearchEnv === undefined || enableTorrentSearchEnv === null
        ? enableTmdb === undefined || enableTmdb === null
          ? true
          : Boolean(enableTmdb)
        : Boolean(enableTorrentSearchEnv);

    const sources: TorrentSource[] = ['archive'];
    if (enableTorrentSearch) {
      sources.push('torrentsearch');
    }
    this.torrentSources = sources;
    this.archiveCollections = this.parseArchiveCollections(
      this.config.get<string>('INTERNET_ARCHIVE_COLLECTIONS', ''),
    );
    if (this.torrentSources.includes('torrentsearch')) {
      try {
        TorrentSearchApi.enablePublicProviders();
        if (!TorrentSearchApi.isProviderActive('Yts')) {
          TorrentSearchApi.enableProvider('Yts');
        }
      } catch (err) {
        this.logger.warn(
          `Failed to initialize torrent-search-api providers: ${
            (err as Error)?.message || err
          }`,
        );
      }
    }
  }

  async enrich(movie: Movie): Promise<void> {
    if (!movie?.title || !this.torrentSources.length) {
      return;
    }
    // For Internet Archive–backed movies, only use Archive torrents so that
    // playback always goes through the Archive BitTorrent pipeline.
    const archiveIdentifier = this.getArchiveIdentifier(movie);
    const sourcesToUse: TorrentSource[] = archiveIdentifier
      ? (['archive'] as TorrentSource[])
      : this.torrentSources;

    // Start from any existing torrents but drop HTTP/mp4-style entries.
    const aggregated: MovieTorrent[] = Array.isArray(movie.torrents)
      ? movie.torrents.filter((t) => t && t.type !== 'http')
      : [];
    this.logger.debug(
      `enrich: movieId=${movie.id} title="${movie.title}" sourcesToUse=${sourcesToUse.join(
        ',',
      )}`,
    );

    for (const source of sourcesToUse) {
      if (source === 'archive') {
        const results = await this.withTimeout<MovieTorrent[]>(
          this.fetchArchiveTorrents(movie),
          15000,
          `fetchArchiveTorrents movie=${movie.id}`,
          [],
        );
        aggregated.push(...results);
      } else if (source === 'torrentsearch') {
        const results = await this.withTimeout<MovieTorrent[]>(
          this.fetchTorrentSearchResults(movie),
          45000,
          `fetchTorrentSearchResults movie=${movie.id}`,
          [],
        );
        aggregated.push(...results);
      }
    }
    if (!aggregated.length) {
      this.logger.debug(`enrich: no torrents found for movieId=${movie.id}`);
      return;
    }
    this.logger.debug(
      `enrich: found ${aggregated.length} raw torrents for movieId=${movie.id}`,
    );
    movie.torrents = this.dedupeTorrents(aggregated);
  }

  private async fetchArchiveTorrents(movie: Movie): Promise<MovieTorrent[]> {
    if (!this.useArchiveCatalog) return [];
    const candidates = new Set<string>();
    const direct = this.getArchiveIdentifier(movie);
    if (direct) {
      candidates.add(direct);
    } else if (movie.title) {
      const docs = await searchArchiveDocs({
        query: movie.title,
        page: 1,
        rows: 3,
        collections: this.archiveCollections,
        requireTorrent: true,
      });
      docs.forEach((doc) => candidates.add(doc.identifier));
    }
    if (!candidates.size) {
      this.logger.debug(
        `fetchArchiveTorrents: no archive candidates for movieId=${movie.id} title="${movie.title}"`,
      );
      return [];
    }
    this.logger.debug(
      `fetchArchiveTorrents: movieId=${movie.id} candidates=${Array.from(
        candidates,
      ).join(',')}`,
    );
    const torrents: MovieTorrent[] = [];
    for (const identifier of candidates) {
      const files = await fetchArchiveFiles(identifier);
      torrents.push(...this.buildTorrentsFromArchiveFiles(identifier, files));
    }
    this.logger.debug(
      `fetchArchiveTorrents: built ${torrents.length} torrents for movieId=${movie.id}`,
    );
    return torrents;
  }

  private pickLargestVideo(files: Array<{ name?: string; size?: string }>) {
    const videoFiles = files.filter((file) =>
      /\.(mp4|mkv|avi|mov|webm)$/i.test(file.name || ''),
    );
    if (!videoFiles.length) {
      return null;
    }
    return videoFiles.sort(
      (a, b) =>
        (this.parseArchiveSize(b.size) || 0) - (this.parseArchiveSize(a.size) || 0),
    )[0];
  }

  private parseArchiveSize(size?: string) {
    if (!size) return undefined;
    const parsed = Number(size);
    return Number.isFinite(parsed) ? parsed : undefined;
  }

  private extractQualityLabel(name?: string) {
    if (!name) return undefined;
    const match = /(\d{3,4}p)/i.exec(name);
    if (match) return match[1].toUpperCase();
    return undefined;
  }

  private getArchiveIdentifier(movie: Movie): string | null {
    const direct = movie?.sources?.find(
      (src) => src?.source === 'internet-archive' && src.id,
    );
    if (direct?.id) return String(direct.id);
    if (isArchiveMovieId(movie?.id)) {
      return archiveIdentifierFromId(movie.id);
    }
    return null;
  }

  private buildTorrentsFromArchiveFiles(
    identifier: string,
    files?: ArchiveFile[] | null,
  ): MovieTorrent[] {
    if (!files?.length) return [];
    const torrents: MovieTorrent[] = [];
    const baseUrl = `https://archive.org/download/${identifier}/`;
    const torrentFile = files.find((file) => /\.torrent$/i.test(file.name || ''));
    const videoFile = this.pickLargestVideo(files);
    if (torrentFile) {
      this.logger.debug(
        `buildTorrentsFromArchiveFiles: using torrent file ${torrentFile.name} for identifier=${identifier}`,
      );
      torrents.push({
        source: 'internet-archive',
        name: torrentFile.name || identifier,
        type: 'torrent',
        quality: this.extractQualityLabel(videoFile?.name || torrentFile.name),
        url: `${baseUrl}${torrentFile.name}`,
        sizeBytes: this.parseArchiveSize(torrentFile.size),
      });
    }
    return torrents;
  }

  private async fetchTorrentSearchResults(movie: Movie): Promise<MovieTorrent[]> {
    const title = movie.title?.trim();
    if (!title) return [];
    try {
      const queries = new Set<string>();
      queries.add(title);

      const simplified = title
        .replace(/[-:]/g, ' ')
        .replace(/\s{2,}/g, ' ')
        .trim();
      if (simplified && simplified !== title) {
        queries.add(simplified);
      }

      const short =
        simplified.length > 20
          ? simplified
              .split(' ')
              .slice(0, 3)
              .join(' ')
          : simplified;
      if (short && short.length >= 4) {
        queries.add(short);
      }

      const collected: MovieTorrent[] = [];

      for (const query of queries) {
        const results: Torrent[] = await TorrentSearchApi.search(query, 'All', 10);
        const limited = results.slice(0, 10);
        const batch: MovieTorrent[] = [];
        for (const torrent of limited) {
          const details = torrent as Record<string, any>;
          let magnet: string | undefined;
          try {
            magnet = await TorrentSearchApi.getMagnet(torrent);
          } catch {
            magnet = details?.magnet;
          }
          const link = magnet || details?.magnet || details?.link;
          const seeds = Number.isFinite(Number(details?.seeds))
            ? Number(details.seeds)
            : undefined;
          const rawName = String(details?.title || details?.name || '');
          const name = rawName.toLowerCase();

          const isPlaceholder =
            (!magnet && (!link || /no\s+results\s+returned/i.test(link))) ||
            /no\s+results\s+returned/i.test(name);

          if (isPlaceholder) {
            continue;
          }

          batch.push({
            source: details?.provider || 'torrent-search-api',
            name: rawName || undefined,
            quality: details?.quality,
            magnet,
            url: link,
            seeds,
            peers: Number.isFinite(Number(details?.peers))
              ? Number(details.peers)
              : undefined,
            sizeBytes: this.parseSizeString(details?.size),
            type: 'torrent',
          });
        }

        collected.push(...batch);

        const hasSeeded = collected.some(
          (t) => typeof t.seeds === 'number' && t.seeds > 0,
        );
        if (hasSeeded) break;
      }

      const withSeeds = collected.filter(
        (t) => typeof t.seeds === 'number' && t.seeds > 0,
      );
      return withSeeds.length ? withSeeds : collected;
    } catch {
      return [];
    }
  }

  private parseSizeString(size?: string) {
    if (!size) return undefined;
    const match = /([\d.]+)\s*(KB|MB|GB|TB)/i.exec(size);
    if (!match) return undefined;
    const value = parseFloat(match[1]);
    if (!Number.isFinite(value)) return undefined;
    const unit = match[2].toUpperCase();
    const multipliers: Record<string, number> = {
      KB: 1024,
      MB: 1024 ** 2,
      GB: 1024 ** 3,
      TB: 1024 ** 4,
    };
    return Math.round(value * (multipliers[unit] || 1));
  }

  private dedupeTorrents(items: MovieTorrent[]): MovieTorrent[] {
    const deduped = new Map<string, MovieTorrent>();
    items.forEach((torrent) => {
      const key =
        torrent.magnet ||
        torrent.url ||
        `${torrent.source}:${torrent.quality}:${torrent.sizeBytes}`;
      if (!deduped.has(key)) {
        deduped.set(key, torrent);
      }
    });
    return Array.from(deduped.values());
  }

  private parseArchiveCollections(raw?: string): string[] {
    if (!raw) return [];
    return raw
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
  }

  private async withTimeout<T>(
    promise: Promise<T>,
    ms: number,
    label: string,
    fallback: T,
  ): Promise<T> {
    let timeoutId: any;
    try {
      return await Promise.race<T>([
        promise,
        new Promise<T>((resolve) => {
          timeoutId = setTimeout(() => {
            this.logger.warn(`Torrent enrichment timeout after ${ms}ms in ${label}`);
            resolve(fallback);
          }, ms);
        }),
      ]);
    } finally {
      if (timeoutId) {
        clearTimeout(timeoutId);
      }
    }
  }
}
