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
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';

@Controller({
  path: '',
  version: '1',
})
export class AuthController {
  constructor(private readonly authService: AuthService, private readonly configService: ConfigService) {}

  @Post('auth/register')
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Post('auth/login')
  async login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }

  @UseGuards(LocalAuthGuard)
  @Post('auth/local')
  async localLogin(@CurrentUser() user: User) {
    return this.authService.loginUser(user);
  }

  @Post('auth/logout')
  logout() {
    return this.authService.logout();
  }

  @UseGuards(JwtAuthGuard)
  @Post('auth/refresh')
  async refresh(@CurrentUser() user: User) {
    // Re-issue a fresh access token for the currently authenticated
    // user. This enables a "sliding session" behavior as long as the
    // client keeps interacting with the API before the token fully
    // expires.
    return this.authService.loginUser(user);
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

  @Get('auth/github')
  @UseGuards(AuthGuard('github'))
  githubLogin() {
    return;
  }

  @Get('auth/github/callback')
  @UseGuards(AuthGuard('github'))
  async githubCallback(@CurrentUser() user: User, @Res() res: Response) {
    return this.oauthRedirect(user, res);
  }

  private async oauthRedirect(user: User, res: Response) {
    const frontendUrl = this.configService.get<string>('APP_URL', 'http://localhost:5173');
    const token = await this.authService.loginUser(user);
    const redirectUrl = `${frontendUrl}/oauth/callback?token=${encodeURIComponent(token.accessToken)}`;
    return res.redirect(302, redirectUrl);
  }
}
