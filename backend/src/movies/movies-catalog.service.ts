import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Movie } from './entities/movie.entity';
import { QueryMoviesDto } from './dto/query-movies.dto';
import {
  archiveDocToMovie,
  popularArchiveDocs,
  searchArchiveDocs,
  fetchArchiveMovie,
  isArchiveMovieId,
  archiveIdentifierFromId,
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

@Injectable()
export class MoviesCatalogService {
  private readonly logger = new Logger(MoviesCatalogService.name);
  private readonly useArchiveCatalog = true;
  private readonly archiveCollections: string[];
  private readonly tmdbToken: string | undefined;
  private readonly tmdbEnabled: boolean;

  constructor(private readonly config: ConfigService) {
    this.archiveCollections = this.parseArchiveCollections(
      this.config.get<string>('INTERNET_ARCHIVE_COLLECTIONS', ''),
    );
    this.tmdbToken = this.config.get<string>('TMDB_ACCESS_TOKEN');
    const enableTmdb = this.config.get<boolean>('ENABLE_TMDB');
    // When ENABLE_TMDB is not explicitly set, fall back to allowing
    // TMDb as long as we have a token configured.
    this.tmdbEnabled = enableTmdb === undefined || enableTmdb === null ? true : Boolean(enableTmdb);
  }

  private get useTmdbCatalog(): boolean {
    return this.tmdbEnabled && !!this.tmdbToken;
  }

  private lang(l?: string) {
    if (!l) return undefined;
    if (l.startsWith('fr')) return 'fr-FR';
    if (l.startsWith('en')) return 'en-US';
    return l;
  }

  async list(
    query: QueryMoviesDto,
    lang?: string,
  ): Promise<{ items: Movie[]; hasMore: boolean }> {
    const page = query.page || 1;
    const limit = query.pageSize ?? 20;
    const term = query.search?.trim();
    return this.fetchCatalogListings(term, page, limit, lang, query);
  }

  async resolveById(id: string, lang?: string): Promise<Movie | null> {
    if (this.useArchiveCatalog && isArchiveMovieId(id)) {
      const archiveMovie = await fetchArchiveMovie(archiveIdentifierFromId(id));
      if (!archiveMovie) return null;
      await this.enrichArchiveMovieMetadata(archiveMovie as Movie, lang);
      return archiveMovie as Movie;
    }

    if (this.useTmdbCatalog && /^\d+$/.test(id)) {
      const info = await tmdbGetMovieDetails(this.tmdbToken as string, id, this.lang(lang), true);
      if (!info) return null;

      const movie = {
        ...mapTmdbItemToMovie(info),
        imdbId: info.external_ids?.imdb_id ?? undefined,
        synopsis: info.overview,
      } as Movie;

      applyTmdbCredits(info, movie);
      return movie;
    }

    return null;
  }

  private async listPopular(p: number, lang?: string) {
    if (!this.useTmdbCatalog) return [];
    return tmdbListPopular(this.tmdbToken as string, p, this.lang(lang));
  }

  private async listSearch(q: string, p: number, lang?: string, query?: QueryMoviesDto) {
    if (!this.useTmdbCatalog) return [];
    return tmdbSearchMovies(this.tmdbToken as string, q, p, this.lang(lang), {
      minYear: query?.minYear,
      maxYear: query?.maxYear,
    });
  }

  private async listDiscover(p: number, lang?: string, query?: QueryMoviesDto) {
    if (!this.useTmdbCatalog) return [];
    return tmdbDiscoverMovies(this.tmdbToken as string, p, this.lang(lang), {
      sortBy: query?.sortBy,
      order: query?.order,
      minYear: query?.minYear,
      maxYear: query?.maxYear,
      minRating: query?.minRating,
      genre: query?.genre,
    });
  }

  private async listArchivePopular(
    page: number,
    limit: number,
    query?: QueryMoviesDto,
  ): Promise<Movie[]> {
    if (!this.useArchiveCatalog) return [];

    // For Internet Archive, when the caller has not explicitly chosen
    // a sort order (the default "Sort by name, ascending" coming from
    // the UI), prefer a popularity-oriented order based on downloads
    // instead of alphabetical sorting. This matches the subject's
    // requirement that, when no search has been performed, the app
    // displays the most popular videos according to a criterion of
    // our choice (downloads, peers, seeders, etc.).
    const hasExplicitSort =
      !!query &&
      ((query.sortBy && query.sortBy !== 'title') ||
        (query.sortBy === 'title' && query.order && query.order !== 'ASC'));

    const sortBy = hasExplicitSort ? query?.sortBy : undefined;
    const order = hasExplicitSort ? query?.order : undefined;

    const docs = await popularArchiveDocs({
      page,
      rows: limit,
      collections: this.archiveCollections,
      minYear: query?.minYear,
      maxYear: query?.maxYear,
      genre: query?.genre,
      sortBy,
      order,
      lang: query?.lang,
      requireTorrent: true,
    });
    return docs.map((doc) => archiveDocToMovie(doc));
  }

  private async listArchiveSearch(
    term: string,
    page: number,
    limit: number,
    query?: QueryMoviesDto,
  ): Promise<Movie[]> {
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
      lang: query?.lang,
      requireTorrent: true,
    });
    return docs.map((doc) => archiveDocToMovie(doc));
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
    const enableTmdb = this.useTmdbCatalog && (source === 'tmdb' || source === 'both');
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
          (Array.isArray((movie as any).sourceHints) &&
            (movie as any).sourceHints.includes('internet-archive')) ||
          (Array.isArray(movie.sources) &&
            movie.sources.some((s) => s?.source === 'internet-archive'));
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
    const existing = Array.isArray((movie as any).sourceHints)
      ? (movie as any).sourceHints
      : [];
    (movie as any).sourceHints = Array.from(new Set([...(existing as string[]), hint]));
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

    const candidate = await tmdbSearchSingleByTitle(
      this.tmdbToken as string,
      title,
      this.lang(lang),
    );
    if (!candidate) return;

    const tmdbId = candidate.id;
    if (!tmdbId) return;

    const info = await tmdbGetMovieDetails(
      this.tmdbToken as string,
      String(tmdbId),
      this.lang(lang),
      true,
    );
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
