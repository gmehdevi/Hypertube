import { CommentsService } from './comments.service';
import { CreateCommentDto } from './dto/create-comment.dto';
import { UpdateCommentDto } from './dto/update-comment.dto';
import { User } from '../users/entities/user.entity';
export declare class CommentsController {
    private readonly commentsService;
    constructor(commentsService: CommentsService);
    findLatest(limit?: string): Promise<import("./entities/comment.entity").Comment[]>;
    findOne(id: string): Promise<import("./entities/comment.entity").Comment>;
    create(dto: CreateCommentDto, user: User): Promise<import("./entities/comment.entity").Comment>;
    createForMovie(movieId: string, dto: UpdateCommentDto, user: User): Promise<import("./entities/comment.entity").Comment>;
    update(id: string, dto: UpdateCommentDto, user: User): Promise<import("./entities/comment.entity").Comment>;
    remove(id: string, user: User): Promise<void>;
}
