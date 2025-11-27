import { UsersService } from './users.service';
import { UpdateUserDto } from './dto/update-user.dto';
import { User } from './entities/user.entity';
export declare class UsersController {
    private readonly usersService;
    constructor(usersService: UsersService);
    findAll(): Promise<Partial<User>[]>;
    findOne(id: string): Promise<Partial<User> | null>;
    update(id: string, updateUserDto: UpdateUserDto, user: User): Promise<Partial<User>>;
}
