import { User } from '../../users/entities/user.entity';
import { Movie } from '../../movies/entities/movie.entity';
export declare class UserMovieStatus {
    userId: string;
    movieId: string;
    user: User;
    movie: Movie;
    watched: boolean;
    progressSeconds?: number | null;
    lastWatchedAt?: Date | null;
}
