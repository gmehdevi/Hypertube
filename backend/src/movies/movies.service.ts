import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { Movie } from './entities/movie.entity';
import { QueryMoviesDto } from './dto/query-movies.dto';
import type { Paginated } from '@hypertube/shared/types';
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
import {
  tmdbDiscoverMovies,
  tmdbGetMovieDetails,
  tmdbListPopular,
  tmdbSearchMovies,
  tmdbSearchSingleByTitle,
  mapTmdbItemToMovie,
  applyTmdbCredits,
} from './tmdb.provider';

type TorrentSource = 'archive' | 'torrentsearch';
type MovieTorrent = NonNullable<Movie['torrents']>[number];

@Injectable()
export class MoviesService {
  private logger = new Logger(MoviesService.name);
  private readonly useArchiveCatalog: boolean;
  private readonly torrentSources: TorrentSource[];
  private readonly archiveCollections: string[];

  constructor(
    @InjectRepository(Movie) private movieRepo: Repository<Movie>,
    @InjectRepository(UserMovieStatus) private statRepo: Repository<UserMovieStatus>,
    private config: ConfigService,
    private streamSvc: StreamingService,
    private subs: SubtitlesService,
  ) {
    this.useArchiveCatalog = true;
    this.torrentSources = ['archive', 'torrentsearch'];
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
  private get useTmdbCatalog(): boolean {
    return !!this.tmdbToken;
  }
  private lang(l?: string) {
    if (!l) return undefined;
    if (l.startsWith('fr')) return 'fr-FR';
    if (l.startsWith('en')) return 'en-US';
    return l;
  }

  private async listPopular(p: number, lang?: string) {
    if (!this.useTmdbCatalog) return [];
    return tmdbListPopular(this.tmdbToken, p, this.lang(lang));
  }

  private async listSearch(q: string, p: number, lang?: string, query?: QueryMoviesDto) {
    if (!this.useTmdbCatalog) return [];
    return tmdbSearchMovies(this.tmdbToken, q, p, this.lang(lang), {
      minYear: query?.minYear,
      maxYear: query?.maxYear,
    });
  }

  private async listDiscover(p: number, lang?: string, query?: QueryMoviesDto) {
    if (!this.useTmdbCatalog) return [];
    return tmdbDiscoverMovies(this.tmdbToken, p, this.lang(lang), {
      sortBy: query?.sortBy,
      order: query?.order,
      minYear: query?.minYear,
      maxYear: query?.maxYear,
      minRating: query?.minRating,
      genre: query?.genre,
    });
  }

  async findAll(q: QueryMoviesDto, uid?: string, lang?: string): Promise<Paginated<Movie>> {
    const page = q.page || 1;
    const limit = q.pageSize ?? 20;
    const term = q.search?.trim();
    let { items, hasMore } = await this.fetchCatalogListings(term, page, limit, lang, q);

    await this.attachStatuses(items, uid);

    if (uid && q.favoritesOnly) {
      items = items.filter((movie) => (movie as any).userStatus?.favorite);
      hasMore = false;
    }

    return {
      items,
      page,
      pageSize: items.length,
      total: items.length,
      hasMore,
    };
  }
  

  async findOne(id: string, uid?: string, lang?: string): Promise<Movie> {
    const bySlug = await this.movieRepo.findOne({ where: { slug: id } });
    if (bySlug) {
      await this.subs.prefetch(bySlug, lang);
      return this.attachStatus(bySlug, uid);
    }

    if (this.useArchiveCatalog && isArchiveMovieId(id)) {
      const archiveMovie = await fetchArchiveMovie(archiveIdentifierFromId(id));
      if (!archiveMovie) throw new NotFoundException('Movie not found');
      await this.enrichArchiveMovieMetadata(archiveMovie, lang);
      await this.subs.prefetch(archiveMovie, lang);
      return this.attachStatus(archiveMovie, uid);
    }

    if (this.useTmdbCatalog && /^\d+$/.test(id)) {
      const info = await tmdbGetMovieDetails(this.tmdbToken, id, this.lang(lang), true);
      if (!info) throw new NotFoundException('Movie not found');

      const movie = {
        ...mapTmdbItemToMovie(info),
        imdbId: info.external_ids?.imdb_id ?? undefined,
        synopsis: info.overview,
      } as Movie;

      applyTmdbCredits(info, movie);

      await this.subs.prefetch(movie, lang);
      return this.attachStatus(movie, uid);
    }

    throw new NotFoundException('Movie not found');
  }

  private async fetchCatalogListings(
    term: string | undefined,
    page: number,
    limit: number,
    lang?: string,
    query?: QueryMoviesDto,
  ) {
    const jobs: Array<Promise<Movie[]>> = [];
    const source = query?.source || 'both';
    const enableTmdb = (!!this.tmdbToken) && (source === 'tmdb' || source === 'both');
    const enableArchive = this.useArchiveCatalog && (source === 'archive' || source === 'both');

    const addJob = (enabled: boolean, job: () => Promise<Movie[]>) => {
      if (enabled) jobs.push(job());
    };

    if (term) {
      addJob(enableTmdb, () => this.listSearch(term, page, lang, query));
      addJob(enableArchive, () => this.listArchiveSearch(term, page, limit, query));
    } else {
      const hasTmdbFilters = Boolean(
        query?.minYear ||
          query?.maxYear ||
          typeof query?.minRating === 'number' ||
          query?.genre ||
          (query?.sortBy && query.sortBy !== 'title') ||
          (query?.sortBy === 'title' && query?.order && query.order !== 'ASC'),
      );
      if (hasTmdbFilters) {
        addJob(enableTmdb, () => this.listDiscover(page, lang, query));
      } else {
        addJob(enableTmdb, () => this.listPopular(page, lang));
      }
      addJob(enableArchive, () => this.listArchivePopular(page, limit, query));
    }

    const lists = jobs.length ? await Promise.all(jobs) : [];
    let items = this.mergeMovieLists(lists).filter((movie) => !!movie?.title);
    items = this.applyFilters(items, query);
    items = this.applySort(items, query);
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
    await this.enrichWithTorrentSources(movie);
    return this.streamSvc.stream(movie, res, range, lang);
  }

  private async listArchivePopular(page: number, limit: number, query?: QueryMoviesDto): Promise<Movie[]> {
    if (!this.useArchiveCatalog) return [];
    const docs = await popularArchiveDocs({
      page,
      rows: limit,
      collections: this.archiveCollections,
      minYear: query?.minYear,
      maxYear: query?.maxYear,
      genre: query?.genre,
      sortBy: query?.sortBy,
      order: query?.order,
    });
    return docs.map((doc) => archiveDocToMovie(doc));
  }

  private async listArchiveSearch(term: string, page: number, limit: number, query?: QueryMoviesDto): Promise<Movie[]> {
    if (!this.useArchiveCatalog) return [];
    const docs = await searchArchiveDocs({
      query: term,
      page,
      rows: limit,
      collections: this.archiveCollections,
      minYear: query?.minYear,
      maxYear: query?.maxYear,
      genre: query?.genre,
      sortBy: query?.sortBy,
      order: query?.order,
    });
    return docs.map((doc) => archiveDocToMovie(doc));
  }

  private async attachStatuses(m: Movie[], uid?: string) {
    if (!uid) return;
    const ids = m.map((x) => x.id);
    if (!ids.length) return;
    const rows = await this.statRepo.find({ where: { userId: uid, movieId: In(ids as string[]) } });
    const map = new Map(rows.map((x) => [x.movieId, x]));
    m.forEach((x) => ((x as any).userStatus = map.get(x.id)));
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

  private applyFilters(items: Movie[], query?: QueryMoviesDto): Movie[] {
    if (!query) return items;
    const { minYear, maxYear, minRating, genre } = query;
    const normalizedGenre = genre?.toLowerCase().trim();

    return items.filter((movie) => {
      if (minYear && (movie.year ?? 0) < minYear) return false;
      if (maxYear && (movie.year ?? 0) > maxYear) return false;
      if (typeof minRating === 'number') {
        const rating = typeof movie.rating === 'number' ? movie.rating : undefined;
        const isArchive =
          isArchiveMovieId(movie.id) ||
          Array.isArray((movie as any).sourceHints) &&
            (movie as any).sourceHints.includes('internet-archive') ||
          Array.isArray(movie.sources) &&
            movie.sources.some((s) => s?.source === 'internet-archive');
        if (!isArchive) {
          if (rating === undefined || rating < minRating) return false;
        } else if (typeof rating === 'number' && rating < minRating) {
          return false;
        }
      }
      if (normalizedGenre) {
        const genres = Array.isArray(movie.genres) ? movie.genres : [];
        const hasGenre = genres.some((g) => g.toLowerCase() === normalizedGenre);
        if (!hasGenre) return false;
      }
      return true;
    });
  }

  private applySort(items: Movie[], query?: QueryMoviesDto): Movie[] {
    const sortBy = query?.sortBy || 'title';
    const order = (query?.order || 'ASC').toUpperCase() === 'DESC' ? 'DESC' : 'ASC';
    const factor = order === 'DESC' ? -1 : 1;

    const sorted = [...items];
    sorted.sort((a, b) => {
      if (sortBy === 'title') {
        const at = (a.title || '').toLocaleLowerCase();
        const bt = (b.title || '').toLocaleLowerCase();
        if (at < bt) return -1 * factor;
        if (at > bt) return 1 * factor;
        return 0;
      }
      const av = sortBy === 'year' ? (a.year ?? 0) : (typeof a.rating === 'number' ? a.rating : 0);
      const bv = sortBy === 'year' ? (b.year ?? 0) : (typeof b.rating === 'number' ? b.rating : 0);
      if (av < bv) return -1 * factor;
      if (av > bv) return 1 * factor;
      return 0;
    });
    return sorted;
  }

  private parseArchiveCollections(raw?: string): string[] {
    if (!raw) return [];
    return raw
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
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

  private async enrichArchiveMovieMetadata(movie: Movie, lang?: string) {
    const needsTmdb =
      !movie.imdbId ||
      typeof movie.rating !== 'number' ||
      !movie.runtimeMinutes ||
      !(movie as any).cast ||
      !(movie as any).directors;

    if (!needsTmdb || !this.useTmdbCatalog) {
      return;
    }

    const title = movie.title?.trim();
    if (!title) return;

    const candidate = await tmdbSearchSingleByTitle(this.tmdbToken, title, this.lang(lang));
    if (!candidate) return;

    const tmdbId = candidate.id;
    if (!tmdbId) return;

    const info = await tmdbGetMovieDetails(this.tmdbToken, String(tmdbId), this.lang(lang), true);
    if (!info) return;

    const releaseDate: string | null = info.release_date || info.first_air_date || null;
    const year = releaseDate ? Number(String(releaseDate).slice(0, 4)) : undefined;

    const runtimeMinutes: number | undefined =
      typeof info.runtime === 'number'
        ? info.runtime
        : Array.isArray(info.episode_run_time) && info.episode_run_time.length > 0
        ? info.episode_run_time[0]
        : undefined;

    const genres: string[] | undefined = Array.isArray(info.genres)
      ? info.genres.map((g: any) => g?.name).filter(Boolean)
      : undefined;

    if (!movie.year && year) {
      movie.year = year;
    }
    if (typeof movie.rating !== 'number' && typeof info.vote_average === 'number') {
      movie.rating = info.vote_average;
    }
    if (!movie.runtimeMinutes && runtimeMinutes) {
      movie.runtimeMinutes = runtimeMinutes;
    }
    if (info.overview) {
      movie.synopsis = info.overview;
    }
    if (!movie.posterUrl && info.poster_path) {
      movie.posterUrl = `https://image.tmdb.org/t/p/w500${info.poster_path}`;
    }
    if (!movie.backdropUrl && info.backdrop_path) {
      movie.backdropUrl = `https://image.tmdb.org/t/p/w780${info.backdrop_path}`;
    }
    if (!movie.genres && genres?.length) {
      movie.genres = genres;
    }
    if (!movie.imdbId && info.external_ids?.imdb_id) {
      movie.imdbId = info.external_ids.imdb_id;
    }

    const existingSources = Array.isArray(movie.sources) ? movie.sources : [];
    const hasTmdbSource = existingSources.some(
      (s) => s?.source === 'tmdb' && String(s.id) === String(tmdbId),
    );
    if (!hasTmdbSource) {
      movie.sources = [
        ...existingSources,
        { source: 'tmdb', id: String(tmdbId) },
      ];
    }

    this.tagMovieSource(movie, 'tmdb');
    applyTmdbCredits(info, movie);
  }

}
