import { EntityId, IsoDateString } from './common';

export interface UserMovieStatus {
  userId: EntityId;
  movieId: EntityId;
  watched: boolean;
  progressSeconds?: number;
  lastWatchedAt?: IsoDateString;
  favorite?: boolean;
}
