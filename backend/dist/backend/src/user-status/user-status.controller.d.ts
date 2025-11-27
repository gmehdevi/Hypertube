import { UserStatusService } from './user-status.service';
import { User } from '../users/entities/user.entity';
import { UpdateStatusDto } from './dto/update-status.dto';
export declare class UserStatusController {
    private readonly statusService;
    constructor(statusService: UserStatusService);
    getStatus(movieId: string, user: User): Promise<import("./entities/user-movie-status.entity").UserMovieStatus | null>;
    updateStatus(movieId: string, dto: UpdateStatusDto, user: User): Promise<import("./entities/user-movie-status.entity").UserMovieStatus>;
}
