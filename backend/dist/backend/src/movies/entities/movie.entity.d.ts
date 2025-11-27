import { Comment } from '../../comments/entities/comment.entity';
import { UserMovieStatus } from '../../user-status/entities/user-movie-status.entity';
export declare class Movie {
    id: string;
    title: string;
    slug: string;
    year?: number;
    rating?: number;
    runtimeMinutes?: number;
    durationSeconds?: number;
    imdbId?: string;
    posterUrl?: string;
    backdropUrl?: string;
    synopsis?: string;
    genres?: string[];
    languages?: string[];
    sources?: Array<{
        source: string;
        id: string;
        url?: string;
    }>;
    torrents?: Array<{
        source: string;
        quality?: string;
        type?: string;
        magnet?: string;
        url?: string;
        seeds?: number;
        peers?: number;
        sizeBytes?: number;
    }>;
    subtitleLanguages?: string[];
    storagePath?: string;
    commentCount: number;
    createdAt: Date;
    updatedAt: Date;
    comments?: Comment[];
    userStatuses?: UserMovieStatus[];
}
