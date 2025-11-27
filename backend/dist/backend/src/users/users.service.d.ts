import { Repository } from 'typeorm';
import { User } from './entities/user.entity';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
export declare class UsersService {
    private readonly usersRepository;
    constructor(usersRepository: Repository<User>);
    create(payload: CreateUserDto): Promise<User>;
    findAll(): Promise<User[]>;
    findById(id: string): Promise<User | null>;
    findPublicById(id: string): Promise<Partial<User> | null>;
    findByEmailOrUsername(identifier: string, includePassword?: boolean): Promise<User | null>;
    update(id: string, payload: UpdateUserDto): Promise<User>;
    sanitize(user: User): Partial<User>;
}
