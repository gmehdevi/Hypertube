import { JwtService } from '@nestjs/jwt';
import { UsersService } from '../users/users.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { OAuthTokenDto } from './dto/oauth-token.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { User } from '../users/entities/user.entity';
export declare class AuthService {
    private readonly usersService;
    private readonly jwtService;
    constructor(usersService: UsersService, jwtService: JwtService);
    register(dto: RegisterDto): Promise<{
        accessToken: string;
        user: Partial<User>;
    }>;
    validateUser(usernameOrEmail: string, pass: string): Promise<User>;
    login(payload: LoginDto): Promise<{
        accessToken: string;
        user: Partial<User>;
    }>;
    loginUser(user: User): Promise<{
        accessToken: string;
        user: Partial<User>;
    }>;
    logout(): Promise<{
        success: boolean;
    }>;
    issueOAuthToken(dto: OAuthTokenDto): Promise<{
        tokenType: string;
        scope: string | undefined;
        accessToken: string;
        user: Partial<User>;
    }>;
    forgotPassword(_dto: ForgotPasswordDto): Promise<{
        success: boolean;
    }>;
    resetPassword(_dto: ResetPasswordDto): Promise<{
        success: boolean;
    }>;
    private generateToken;
}
