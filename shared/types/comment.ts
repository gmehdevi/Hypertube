import { EntityId, IsoDateString } from './common';
import { UserPublic } from './user';

export interface CommentDTO {
  id: EntityId;
  movieId: EntityId;
  author: UserPublic;
  content: string;
  createdAt: IsoDateString;
  updatedAt?: IsoDateString;
  movieTitle?: string;
  movieSlug?: string;
  moviePosterUrl?: string | null;
}

export interface CommentCreatePayload {
  movieId: EntityId;
  comment: string;
}

export interface CommentUpdatePayload {
  comment: string;
}
