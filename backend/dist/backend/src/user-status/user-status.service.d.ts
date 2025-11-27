import { Repository } from 'typeorm';
import { UserMovieStatus } from './entities/user-movie-status.entity';
import { UpdateStatusDto } from './dto/update-status.dto';
import { User } from '../users/entities/user.entity';
export declare class UserStatusService {
    private readonly statusRepository;
    constructor(statusRepository: Repository<UserMovieStatus>);
    upsert(user: User, dto: UpdateStatusDto): Promise<UserMovieStatus>;
    forUserAndMovie(userId: string, movieId: string): Promise<UserMovieStatus | null>;
}
