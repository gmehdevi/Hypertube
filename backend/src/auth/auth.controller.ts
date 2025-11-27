import { Body, Controller, Post, UseGuards, Get, Res } from '@nestjs/common';
import { Response } from 'express';
import { AuthGuard } from '@nestjs/passport';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { OAuthTokenDto } from './dto/oauth-token.dto';
import { LocalAuthGuard } from '../common/guards/local-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { User } from '../users/entities/user.entity';
import { ConfigService } from '@nestjs/config';

@Controller({
  path: '',
  version: '1',
})
export class AuthController {
  constructor(private readonly authService: AuthService, private readonly configService: ConfigService) {}

  @Post('auth/register')
  register(@Body() dto: RegisterDto) {
    // Basic log to trace incoming registration payload (without password)
    // eslint-disable-next-line no-console
    console.log('AuthController.register payload:', {
      username: dto.username,
      email: dto.email,
      firstName: dto.firstName,
      lastName: dto.lastName,
    });
    return this.authService.register(dto);
  }

  @Post('auth/login')
  async login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }

  @UseGuards(LocalAuthGuard)
  @Post('auth/local')
  async localLogin(@CurrentUser() user: User) {
    // Passport local strategy attaches user to request
    return this.authService.loginUser(user);
  }

  @Post('auth/logout')
  logout() {
    return this.authService.logout();
  }

  @Post('auth/forgot-password')
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.forgotPassword(dto);
  }

  @Post('auth/reset-password')
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto);
  }

  @Post('oauth/token')
  oauthToken(@Body() dto: OAuthTokenDto) {
    return this.authService.issueOAuthToken(dto);
  }

  @Get('auth/42')
  @UseGuards(AuthGuard('42'))
  fortyTwoLogin() {
    // Redirect handled by passport-42
    return;
  }

  @Get('auth/42/callback')
  @UseGuards(AuthGuard('42'))
  async fortyTwoCallback(@CurrentUser() user: User, @Res() res: Response) {
    return this.oauthRedirect(user, res);
  }

  @Get('auth/google')
  @UseGuards(AuthGuard('google'))
  googleLogin() {
    return;
  }

  @Get('auth/google/callback')
  @UseGuards(AuthGuard('google'))
  async googleCallback(@CurrentUser() user: User, @Res() res: Response) {
    return this.oauthRedirect(user, res);
  }

  private async oauthRedirect(user: User, res: Response) {
    const frontendUrl = this.configService.get<string>('APP_URL', 'http://localhost:5173');
    const token = await this.authService.loginUser(user);
    const redirectUrl = `${frontendUrl}/oauth/callback?token=${encodeURIComponent(token.accessToken)}`;
    return res.redirect(302, redirectUrl);
  }
}
