import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import axios from 'axios';
import { ConfigService } from '@nestjs/config';
import { Movie } from './entities/movie.entity';
import { QueryMoviesDto } from './dto/query-movies.dto';
import type { Paginated } from '@hypertube/shared/types';
import { isUUID } from 'class-validator';
import { UserMovieStatus } from '../user-status/entities/user-movie-status.entity';
import * as TorrentSearchApi from 'torrent-search-api';
import type { Torrent } from 'torrent-search-api';
import { Response } from 'express';
import { StreamingService } from '../streaming/streaming.service';
import { SubtitlesService } from '../subtitles/subtitles.service';
import {
  archiveDocToMovie,
  popularArchiveDocs,
  searchArchiveDocs,
  fetchArchiveMovie,
  fetchArchiveFiles,
  isArchiveMovieId,
  archiveIdentifierFromId,
  ArchiveFile,
} from './archive.provider';

type TorrentSource = 'archive' | 'torrentsearch';
type CatalogSource = 'tmdb' | 'archive';
type MovieTorrent = NonNullable<Movie['torrents']>[number];

@Injectable()
export class MoviesService {
  private logger = new Logger(MoviesService.name);
  private readonly movieSources: CatalogSource[];
  private readonly useArchiveCatalog: boolean;
  private useTmdbCatalog: boolean;
  private readonly torrentSources: TorrentSource[];
  private readonly archiveCollections: string[];

  constructor(
    @InjectRepository(Movie) private movieRepo: Repository<Movie>,
    @InjectRepository(UserMovieStatus) private statRepo: Repository<UserMovieStatus>,
    private config: ConfigService,
    private streamSvc: StreamingService,
    private subs: SubtitlesService,
  ) {
    this.movieSources = this.parseMovieSources(this.config.get<string>('MOVIE_SOURCES', 'tmdb,archive'));
    this.useArchiveCatalog = this.movieSources.includes('archive');
    this.useTmdbCatalog = this.movieSources.includes('tmdb');
    if (!this.useArchiveCatalog && !this.useTmdbCatalog) {
      this.useTmdbCatalog = true;
    }
    this.torrentSources = this.deriveTorrentSources(this.movieSources);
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
        this.logger.warn(`Failed to initialize torrent-search-api providers: ${(err as Error)?.message || err}`);
      }
    }
  }

  private tmdbToken = this.config.get('TMDB_ACCESS_TOKEN');
  private lang(l?: string) {
    if (!l) return undefined;
    if (l.startsWith('fr')) return 'fr-FR';
    if (l.startsWith('en')) return 'en-US';
    return l;
  }

  private async tmdb<T>(path: string, params?: any) {
    if (!this.tmdbToken) return null;
    try {
      const res = await axios.get<T>(`https://api.themoviedb.org/3${path}`, {
        headers: { Authorization: `Bearer ${this.tmdbToken}` },
        params,
      });
      return res.data;
    } catch {
      return null;
    }
  }

  private item(i: any): Movie {
    const releaseDate: string | null = i.release_date || i.first_air_date || null;
    const year = releaseDate ? Number(String(releaseDate).slice(0, 4)) : undefined;

    const runtimeMinutes: number | undefined =
      typeof i.runtime === 'number'
        ? i.runtime
        : Array.isArray(i.episode_run_time) && i.episode_run_time.length > 0
        ? i.episode_run_time[0]
        : undefined;

    const genres: string[] | undefined = Array.isArray(i.genres)
      ? i.genres.map((g: any) => g?.name).filter(Boolean)
      : undefined;
  
    const movie = {
      id: String(i.id),
      slug: String(i.id),
      title: i.title || i.original_title || i.name || i.original_name,
      originalTitle: i.original_title || i.original_name || undefined,
      synopsis: i.overview,
      posterUrl: i.poster_path ? `https://image.tmdb.org/t/p/w500${i.poster_path}` : undefined,
      backdropUrl: i.backdrop_path ? `https://image.tmdb.org/t/p/w780${i.backdrop_path}` : undefined,
      rating: i.vote_average,
      year,
      runtimeMinutes,
      genres,
      subtitleLanguages: [],
      createdAt: new Date(),
      updatedAt: new Date(),
      sources: [{ source: 'tmdb', id: String(i.id) }],
      commentCount: 0,
    } as Movie;
    this.tagMovieSource(movie, 'tmdb');
    return movie;
  }
  

  private async listPopular(p: number, lang?: string) {
    if (!this.useTmdbCatalog || !this.tmdbToken) return [];
    const res = await this.tmdb<any>('/movie/popular', { page: p, language: this.lang(lang) });
    return res?.results?.map((r: any) => this.item(r)) ?? [];
  }

  private async listSearch(q: string, p: number, lang?: string) {
    if (!this.useTmdbCatalog || !this.tmdbToken) return [];
    const res = await this.tmdb<any>('/search/movie', { query: q, page: p, include_adult: false, language: this.lang(lang) });
    return res?.results?.map((r: any) => this.item(r)) ?? [];
  }

  async findAll(q: QueryMoviesDto, uid?: string, lang?: string): Promise<Paginated<Movie>> {
    const page = q.page || 1;
    const limit = q.pageSize ?? 20;
    const term = q.search?.trim();
    const { items, hasMore } = await this.fetchCatalogListings(term, page, limit, lang);

    await this.attachStatuses(items, uid);

    return {
      items,
      page,
      pageSize: items.length,
      total: items.length,
      hasMore,
    };
  }
  

  async findOne(id: string, uid?: string, lang?: string): Promise<Movie> {
    if (isUUID(id)) {
      const db = await this.movieRepo.findOne({ where: { id } });
      if (db) {
        await this.enrichWithTorrentSources(db);
        return this.attachStatus(db, uid);
      }
    }
    const bySlug = await this.movieRepo.findOne({ where: { slug: id } });
    if (bySlug) {
      await this.enrichWithTorrentSources(bySlug);
      return this.attachStatus(bySlug, uid);
    }

    if (this.useArchiveCatalog && isArchiveMovieId(id)) {
      const archiveMovie = await fetchArchiveMovie(archiveIdentifierFromId(id));
      if (!archiveMovie) throw new NotFoundException('Movie not found');
      await this.enrichWithTorrentSources(archiveMovie);
      return this.attachStatus(archiveMovie, uid);
    }

    if (this.useTmdbCatalog && /^\d+$/.test(id)) {
      const info = await this.tmdb<any>(`/movie/${id}`, {
        language: this.lang(lang),
        append_to_response: 'external_ids',
      });
      if (!info) throw new NotFoundException('Movie not found');

      const movie = {
        ...this.item(info),
        imdbId: info.external_ids?.imdb_id ?? undefined,
        synopsis: info.overview,
      } as Movie;

      await Promise.all([this.subs.prefetch(movie, lang), this.enrichWithTorrentSources(movie)]);
      return this.attachStatus(movie, uid);
    }

    throw new NotFoundException('Movie not found');
  }

  private async fetchCatalogListings(
    term: string | undefined,
    page: number,
    limit: number,
    lang?: string,
  ) {
    const jobs: Array<Promise<Movie[]>> = [];

    const addJob = (enabled: boolean, job: () => Promise<Movie[]>) => {
      if (enabled) jobs.push(job());
    };

    if (term) {
      addJob(this.useTmdbCatalog, () => this.listSearch(term, page, lang));
      addJob(this.useArchiveCatalog, () => this.listArchiveSearch(term, page, limit));
    } else {
      addJob(this.useTmdbCatalog, () => this.listPopular(page, lang));
      addJob(this.useArchiveCatalog, () => this.listArchivePopular(page, limit));
    }

    const lists = jobs.length ? await Promise.all(jobs) : [];
    const items = this.mergeMovieLists(lists).filter((movie) => !!movie?.title);
    const hasMore = lists.some((list) => list.length >= limit);

    return { items, hasMore };
  }


  async serveSubtitle(id: string, lang: string, res: Response) {
    const movie = await this.findOne(id);
    const file = await this.subs.getSubtitleFile(movie, lang);
    if (!file) throw new NotFoundException('No subtitles');
    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
    return res.sendFile(file);
  }

  async stream(id: string, res: Response, range?: string, lang?: string) {
    const movie = await this.findOne(id, undefined, lang);
    return this.streamSvc.stream(movie, res, range, lang);
  }

  private async listArchivePopular(page: number, limit: number): Promise<Movie[]> {
    if (!this.useArchiveCatalog) return [];
    const docs = await popularArchiveDocs({
      page,
      rows: limit,
      collections: this.archiveCollections,
    });
    return docs.map((doc) => archiveDocToMovie(doc));
  }

  private async listArchiveSearch(term: string, page: number, limit: number): Promise<Movie[]> {
    if (!this.useArchiveCatalog) return [];
    const docs = await searchArchiveDocs({
      query: term,
      page,
      rows: limit,
      collections: this.archiveCollections,
    });
    return docs.map((doc) => archiveDocToMovie(doc));
  }

  private async attachStatuses(m: Movie[], uid?: string) {
    if (!uid) return;
    const ids = m.filter((x) => isUUID(x.id)).map((x) => x.id);
    if (!ids.length) return;
    const rows = await this.statRepo.find({ where: { userId: uid, movieId: In(ids) } });
    const map = new Map(rows.map(x => [x.movieId, x]));
    m.forEach(x => (x as any).userStatus = map.get(x.id));
  }

  private async attachStatus(m: Movie, uid?: string) {
    await this.attachStatuses([m], uid);
    return m;
  }

  private mergeMovieLists(lists: Movie[][]): Movie[] {
    const map = new Map<string, Movie>();
    lists
      .filter(Boolean)
      .forEach((entries) =>
        entries.forEach((movie) => {
          if (!movie?.id || map.has(movie.id)) return;
          map.set(movie.id, movie);
        }),
      );
    return Array.from(map.values());
  }

  private parseArchiveCollections(raw?: string): string[] {
    if (!raw) return [];
    return raw
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
  }

  private parseMovieSources(raw?: string): CatalogSource[] {
    const normalized = (raw || 'tmdb,archive')
      .split(',')
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean)
      .map((value) => (value === 'archive' ? 'archive' : 'tmdb'));
    return normalized.length ? Array.from(new Set(normalized)) : ['tmdb'];
  }

  private deriveTorrentSources(sources: CatalogSource[]): TorrentSource[] {
    const derived: TorrentSource[] = [];
    if (sources.includes('archive')) {
      derived.push('archive');
    }
    if (sources.includes('tmdb')) {
      derived.push('torrentsearch');
    }
    return derived.length ? derived : ['torrentsearch'];
  }

  private tagMovieSource(movie: Movie, hint: string) {
    const existing = Array.isArray((movie as any).sourceHints) ? (movie as any).sourceHints : [];
    (movie as any).sourceHints = Array.from(new Set([...(existing as string[]), hint]));
  }

  private async enrichWithTorrentSources(movie: Movie) {
    if (!movie?.title || !this.torrentSources.length) {
      return;
    }
    const aggregated: MovieTorrent[] = Array.isArray(movie.torrents) ? [...movie.torrents] : [];
    for (const source of this.torrentSources) {
      if (source === 'archive') {
        aggregated.push(...(await this.fetchArchiveTorrents(movie)));
      } else if (source === 'torrentsearch') {
        aggregated.push(...(await this.fetchTorrentSearchResults(movie)));
      }
    }
    if (!aggregated.length) return;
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
      });
      docs.forEach((doc) => candidates.add(doc.identifier));
    }
    if (!candidates.size) return [];
    const torrents: MovieTorrent[] = [];
    for (const identifier of candidates) {
      const files = await fetchArchiveFiles(identifier);
      torrents.push(...this.buildTorrentsFromArchiveFiles(identifier, files));
    }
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
      (a, b) => (this.parseArchiveSize(b.size) || 0) - (this.parseArchiveSize(a.size) || 0),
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
    const direct = movie?.sources?.find((src) => src?.source === 'internet-archive' && src.id);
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
      torrents.push({
        source: 'internet-archive',
        type: 'torrent',
        quality: this.extractQualityLabel(videoFile?.name || torrentFile.name),
        url: `${baseUrl}${torrentFile.name}`,
        sizeBytes: this.parseArchiveSize(torrentFile.size),
      });
    } else if (videoFile) {
      torrents.push({
        source: 'internet-archive',
        type: 'http',
        quality: this.extractQualityLabel(videoFile.name),
        url: `${baseUrl}${videoFile.name}`,
        sizeBytes: this.parseArchiveSize(videoFile.size),
      });
    }
    return torrents;
  }

  private async fetchTorrentSearchResults(movie: Movie): Promise<MovieTorrent[]> {
    const title = movie.title?.trim();
    if (!title) return [];
    try {
      const results: Torrent[] = await TorrentSearchApi.search(title, 'All', 10);
      const limited = results.slice(0, 5);
      const torrents: MovieTorrent[] = [];
      for (const torrent of limited) {
        const details = torrent as Record<string, any>;
        let magnet: string | undefined;
        try {
          magnet = await TorrentSearchApi.getMagnet(torrent);
        } catch {
          magnet = details?.magnet;
        }
        const link = magnet || details?.magnet || details?.link;
        torrents.push({
          source: details?.provider || 'torrent-search-api',
          quality: details?.quality,
          magnet,
          url: link,
          seeds: Number.isFinite(Number(details?.seeds)) ? Number(details.seeds) : undefined,
          peers: Number.isFinite(Number(details?.peers)) ? Number(details.peers) : undefined,
          sizeBytes: this.parseSizeString(details?.size),
          type: 'torrent',
        });
      }
      return torrents;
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
      const key = torrent.magnet || torrent.url || `${torrent.source}:${torrent.quality}:${torrent.sizeBytes}`;
      if (!deduped.has(key)) {
        deduped.set(key, torrent);
      }
    });
    return Array.from(deduped.values());
  }
}
