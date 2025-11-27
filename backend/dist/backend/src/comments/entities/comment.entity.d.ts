import { User } from '../../users/entities/user.entity';
import { Movie } from '../../movies/entities/movie.entity';
export declare class Comment {
    id: string;
    movie: Movie;
    author: User;
    content: string;
    createdAt: Date;
    updatedAt: Date;
}
