import axios from 'axios';
import type { Movie } from './entities/movie.entity';

const TMDB_HTTP_TIMEOUT_MS = 8000;

export const TMDB_GENRES: Record<number, string> = {
  28: 'Action',
  16: 'Animation',
  35: 'Comedy',
  80: 'Crime',
  18: 'Drama',
  27: 'Horror',
  10749: 'Romance',
  878: 'Sci-Fi',
  53: 'Thriller',
  12: 'Adventure',
  14: 'Fantasy',
  9648: 'Mystery',
  10751: 'Family',
};

export const TMDB_GENRE_IDS: Record<string, number> = Object.entries(TMDB_GENRES).reduce(
  (map, [id, name]) => {
    map[name.toLowerCase()] = Number(id);
    return map;
  },
  {} as Record<string, number>,
);

async function tmdbRequest<T>(token: string | undefined, path: string, params?: any): Promise<T | null> {
  if (!token) return null;
  try {
    const res = await axios.get<T>(`https://api.themoviedb.org/3${path}`, {
      headers: { Authorization: `Bearer ${token}` },
      params,
      timeout: TMDB_HTTP_TIMEOUT_MS,
    });
    return res.data;
  } catch {
    return null;
  }
}

export function mapTmdbItemToMovie(i: any): Movie {
  const releaseDate: string | null = i.release_date || i.first_air_date || null;
  const year = releaseDate ? Number(String(releaseDate).slice(0, 4)) : undefined;

  const runtimeMinutes: number | undefined =
    typeof i.runtime === 'number'
      ? i.runtime
      : Array.isArray(i.episode_run_time) && i.episode_run_time.length > 0
      ? i.episode_run_time[0]
      : undefined;

  let genres: string[] | undefined;
  if (Array.isArray(i.genres)) {
    genres = i.genres.map((g: any) => g?.name).filter(Boolean);
  } else if (Array.isArray(i.genre_ids)) {
    genres = i.genre_ids
      .map((id: number) => TMDB_GENRES[id])
      .filter((name: string | undefined): name is string => Boolean(name));
  }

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
  (movie as any).sourceHints = Array.from(
    new Set([...(Array.isArray((movie as any).sourceHints) ? (movie as any).sourceHints : []), 'tmdb']),
  );
  return movie;
}

export async function tmdbListPopular(
  token: string | undefined,
  page: number,
  lang?: string,
): Promise<Movie[]> {
  const res = await tmdbRequest<any>(token, '/movie/popular', {
    page,
    language: lang,
  });
  return res?.results?.map((r: any) => mapTmdbItemToMovie(r)) ?? [];
}

export async function tmdbSearchMovies(
  token: string | undefined,
  query: string,
  page: number,
  lang?: string,
  opts?: { minYear?: number; maxYear?: number },
): Promise<Movie[]> {
  const params: any = {
    query,
    page,
    include_adult: false,
    language: lang,
  };
  if (opts?.minYear && opts.minYear === opts.maxYear) {
    params.year = opts.minYear;
  }
  const res = await tmdbRequest<any>(token, '/search/movie', params);
  return res?.results?.map((r: any) => mapTmdbItemToMovie(r)) ?? [];
}

export async function tmdbDiscoverMovies(
  token: string | undefined,
  page: number,
  lang: string | undefined,
  query: {
    sortBy?: 'title' | 'year' | 'rating';
    order?: 'ASC' | 'DESC';
    minYear?: number;
    maxYear?: number;
    minRating?: number;
    genre?: string;
  },
): Promise<Movie[]> {
  const sortBy = query.sortBy || 'title';
  const order = (query.order || 'ASC').toUpperCase() === 'DESC' ? 'desc' : 'asc';

  let sortField: string;
  if (sortBy === 'title') {
    sortField = 'title';
  } else if (sortBy === 'year') {
    sortField = 'primary_release_date';
  } else if (sortBy === 'rating') {
    sortField = 'vote_average';
  } else {
    sortField = 'popularity';
  }
  const sortParam = `${sortField}.${order}`;

  const params: any = {
    page,
    language: lang,
    sort_by: sortParam,
    include_adult: false,
  };

  if (query.minYear) {
    params['primary_release_date.gte'] = `${query.minYear}-01-01`;
  }
  if (query.maxYear) {
    params['primary_release_date.lte'] = `${query.maxYear}-12-31`;
  }
  if (typeof query.minRating === 'number') {
    params['vote_average.gte'] = query.minRating;
  }
  if (query.genre) {
    const genreId = TMDB_GENRE_IDS[query.genre.toLowerCase()];
    if (genreId) {
      params.with_genres = genreId;
    }
  }

  const res = await tmdbRequest<any>(token, '/discover/movie', params);
  return res?.results?.map((r: any) => mapTmdbItemToMovie(r)) ?? [];
}

export async function tmdbGetMovieDetails(
  token: string | undefined,
  id: string,
  lang?: string,
  appendCredits = false,
): Promise<any | null> {
  const params: any = { language: lang };
  if (appendCredits) {
    params.append_to_response = 'external_ids,credits';
  }
  return tmdbRequest<any>(token, `/movie/${id}`, params);
}

export async function tmdbSearchSingleByTitle(
  token: string | undefined,
  title: string,
  lang?: string,
): Promise<any | null> {
  const res = await tmdbRequest<any>(token, '/search/movie', {
    query: title,
    page: 1,
    include_adult: false,
    language: lang,
  });
  const results: any[] = Array.isArray(res?.results) ? res.results : [];
  return results[0] ?? null;
}

export function applyTmdbCredits(info: any, movie: Movie) {
  const credits = info?.credits;
  if (!credits) return;

  const crew = Array.isArray(credits.crew) ? credits.crew : [];
  const cast = Array.isArray(credits.cast) ? credits.cast : [];

  const directors = crew
    .filter((member: any) => String(member.job).toLowerCase() === 'director')
    .map((member: any) => String(member.name))
    .filter(Boolean);

  const producers = crew
    .filter((member: any) => {
      const job = String(member.job || '').toLowerCase();
      return job.includes('producer');
    })
    .map((member: any) => String(member.name))
    .filter(Boolean);

  const writers = crew
    .filter((member: any) => {
      const job = String(member.job || '').toLowerCase();
      return job.includes('writer') || job.includes('screenplay');
    })
    .map((member: any) => String(member.name))
    .filter(Boolean);

  const mainCast = cast.slice(0, 5).map((member: any) => ({
    name: String(member.name),
    role: member.character ? String(member.character) : undefined,
  }));

  if (directors.length) {
    (movie as any).directors = directors;
  }
  if (producers.length) {
    (movie as any).producers = producers;
  }
  if (writers.length) {
    (movie as any).writers = writers;
  }
  if (mainCast.length) {
    (movie as any).cast = mainCast;
  }
}
