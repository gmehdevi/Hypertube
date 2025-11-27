import { EntityId, IsoDateString } from './common';
import { UserPublic } from './user';
export interface CommentDTO {
    id: EntityId;
    movieId: EntityId;
    author: UserPublic;
    content: string;
    createdAt: IsoDateString;
    updatedAt?: IsoDateString;
}
export interface CommentCreatePayload {
    movieId: EntityId;
    content: string;
}
export interface CommentUpdatePayload {
    content: string;
}
