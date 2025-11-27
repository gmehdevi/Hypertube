import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { OAuthTokenDto } from './dto/oauth-token.dto';
import { User } from '../users/entities/user.entity';
export declare class AuthController {
    private readonly authService;
    constructor(authService: AuthService);
    register(dto: RegisterDto): Promise<{
        accessToken: string;
        user: Partial<User>;
    }>;
    login(dto: LoginDto): Promise<{
        accessToken: string;
        user: Partial<User>;
    }>;
    localLogin(user: User): Promise<{
        accessToken: string;
        user: Partial<User>;
    }>;
    logout(): Promise<{
        success: boolean;
    }>;
    forgotPassword(dto: ForgotPasswordDto): Promise<{
        success: boolean;
    }>;
    resetPassword(dto: ResetPasswordDto): Promise<{
        success: boolean;
    }>;
    oauthToken(dto: OAuthTokenDto): Promise<{
        tokenType: string;
        scope: string | undefined;
        accessToken: string;
        user: Partial<User>;
    }>;
}
