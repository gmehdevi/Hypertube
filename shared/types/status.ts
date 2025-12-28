import { EntityId, IsoDateString } from './common';

export interface UserMovieStatus {
  userId: EntityId;
  movieId: EntityId;
  watched: boolean;
  progressSeconds?: number;
  lastWatchedAt?: IsoDateString;
  favorite?: boolean;
  watchTimeSeconds?: number;
  completedAt?: IsoDateString;
  watchCount?: number;
}

export interface GenreStat {
  genre: string;
  seconds: number;
}

export interface RecentMovieStat {
  movieId: EntityId;
  title: string;
  posterUrl: string | null;
  lastWatchedAt: IsoDateString;
  progressSeconds?: number | null;
  watched: boolean;
}

export interface UserStats {
  totalWatchTimeSeconds: number;
  completedMoviesCount: number;
  rewatchCount: number;
  topGenres: GenreStat[];
  recentMovies: RecentMovieStat[];
}
