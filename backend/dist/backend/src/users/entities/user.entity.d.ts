import { Comment } from '../../comments/entities/comment.entity';
import { UserMovieStatus } from '../../user-status/entities/user-movie-status.entity';
export declare class User {
    id: string;
    username: string;
    email: string;
    passwordHash: string;
    firstName?: string;
    lastName?: string;
    avatarUrl?: string;
    bio?: string;
    preferredLanguage?: string;
    oauth42Id?: string;
    googleId?: string;
    passwordResetToken?: string;
    passwordResetExpires?: Date;
    createdAt: Date;
    updatedAt: Date;
    comments?: Comment[];
    movieStatuses?: UserMovieStatus[];
}
