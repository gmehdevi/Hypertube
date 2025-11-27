import { Repository } from 'typeorm';
import { Comment } from './entities/comment.entity';
import { CreateCommentDto } from './dto/create-comment.dto';
import { UpdateCommentDto } from './dto/update-comment.dto';
import { Movie } from '../movies/entities/movie.entity';
import { User } from '../users/entities/user.entity';
export declare class CommentsService {
    private readonly commentsRepository;
    private readonly moviesRepository;
    constructor(commentsRepository: Repository<Comment>, moviesRepository: Repository<Movie>);
    create(dto: CreateCommentDto, author: User): Promise<Comment>;
    findLatest(limit?: number): Promise<Comment[]>;
    findOne(id: string): Promise<Comment>;
    update(id: string, dto: UpdateCommentDto, user: User): Promise<Comment>;
    remove(id: string, user: User): Promise<void>;
}
