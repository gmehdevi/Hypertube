import { Injectable, UnauthorizedException, BadRequestException, ConflictException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { UsersService } from '../users/users.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { OAuthTokenDto } from './dto/oauth-token.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { verifyPassword } from '../common/utils/password.util';
import { User } from '../users/entities/user.entity';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import * as nodemailer from 'nodemailer';

@Injectable()
export class AuthService {
  private readonly mailTransporter;

  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {
    this.mailTransporter = nodemailer.createTransport({
      host: this.configService.get<string>('MAIL_HOST', 'mail'),
      port: this.configService.get<number>('MAIL_PORT', 1025),
      secure: false,
      auth: this.configService.get<string>('MAIL_USER')
        ? {
            user: this.configService.get<string>('MAIL_USER'),
            pass: this.configService.get<string>('MAIL_PASSWORD'),
          }
        : undefined,
    });
  }

  async register(dto: RegisterDto) {
    try {
      // eslint-disable-next-line no-console
      console.log('AuthService.register start', {
        username: dto.username,
        email: dto.email,
        firstName: dto.firstName,
        lastName: dto.lastName,
      });
      const user = await this.usersService.create(dto);
      // eslint-disable-next-line no-console
      console.log('AuthService.register created user', { id: user.id, email: user.email, username: user.username });
      return this.generateToken(user);
    } catch (err: any) {
      if (err?.code === '23505' || err?.message?.includes('already exists')) {
        throw new ConflictException('User with same email or username already exists');
      }
      // Log unexpected errors to help diagnose 500s during registration
      // eslint-disable-next-line no-console
      console.error('Registration failed:', err);
      throw err;
    }
  }

  async validateUser(usernameOrEmail: string, pass: string): Promise<User> {
    const user = await this.usersService.findByEmailOrUsername(usernameOrEmail, true);
    if (!user || !user.passwordHash) {
      throw new UnauthorizedException('Invalid credentials');
    }
    const isValid = await verifyPassword(pass, user.passwordHash);
    if (!isValid) {
      throw new UnauthorizedException('Invalid credentials');
    }
    return this.usersService.sanitize(user) as User;
  }

  async login(payload: LoginDto) {
    const user = await this.validateUser(payload.usernameOrEmail, payload.password);
    return this.generateToken(user);
  }

  async loginUser(user: User) {
    return this.generateToken(user);
  }

  async logout() {
    return { success: true };
  }

  async issueOAuthToken(dto: OAuthTokenDto) {
    if (dto.grantType !== 'password') {
      throw new BadRequestException('Unsupported grant_type');
    }
    if (!dto.username || !dto.password) {
      throw new BadRequestException('Missing credentials');
    }
    const expectedClientId = this.configService.get<string>('OAUTH_CLIENT_ID');
    const expectedSecret = this.configService.get<string>('OAUTH_CLIENT_SECRET');
    if (expectedClientId && expectedSecret) {
      if (dto.clientId !== expectedClientId || dto.clientSecret !== expectedSecret) {
        throw new UnauthorizedException('Invalid client');
      }
    }
    const user = await this.validateUser(dto.username, dto.password);
    const token = await this.generateToken(user);
    return {
      ...token,
      tokenType: 'Bearer',
      scope: dto.scope,
    };
  }

  async forgotPassword(dto: ForgotPasswordDto) {
    const user = await this.usersService.findByEmail(dto.email);
    if (!user) {
      // Do not leak existence
      return { success: true };
    }
    const token = crypto.randomBytes(32).toString('hex');
    const hashed = crypto.createHash('sha256').update(token).digest('hex');
    const expires = new Date(Date.now() + 60 * 60 * 1000);
    await this.usersService.setPasswordResetToken(user.id, hashed, expires);
    await this.sendResetEmail(user as User, token);
    return { success: true };
  }

  async resetPassword(dto: ResetPasswordDto) {
    const hashed = crypto.createHash('sha256').update(dto.token).digest('hex');
    const user = await this.usersService.findByResetToken(hashed);
    if (!user || !user.passwordResetExpires || user.passwordResetExpires < new Date()) {
      throw new BadRequestException('Invalid or expired reset token');
    }
    await this.usersService.update(user.id, { password: dto.newPassword });
    await this.usersService.setPasswordResetToken(user.id, null as any, null as any);
    return this.generateToken(user as User);
  }

  async handleOAuthLogin(
    provider: '42' | 'google',
    profile: {
      id: string;
      email?: string;
      username?: string;
      firstName?: string;
      lastName?: string;
      avatarUrl?: string;
      accessToken?: string;
      refreshToken?: string;
    },
  ) {
    if (!profile.id) {
      throw new BadRequestException('OAuth profile missing id');
    }
    const user = await this.usersService.upsertOAuthUser({
      provider,
      oauthId: profile.id,
      email: profile.email,
      username: profile.username,
      firstName: profile.firstName,
      lastName: profile.lastName,
      avatarUrl: profile.avatarUrl,
    });
    return this.usersService.sanitize(user) as User;
  }

  private async generateToken(user: User) {
    const payload = { sub: user.id, username: user.username };
    const accessToken = await this.jwtService.signAsync(payload);
    return {
      accessToken,
      user: this.usersService.sanitize(user),
    };
  }

  private async sendResetEmail(user: User, token: string) {
    const appUrl = this.configService.get<string>('APP_URL', 'http://localhost:5173');
    const resetLink = `${appUrl}/reset-password?token=${token}`;
    const from = this.configService.get<string>('MAIL_FROM', 'no-reply@hypertube.local');
    const username = user.username || user.email;
    const fullName = [user.firstName, user.lastName].filter(Boolean).join(' ');
    const displayName = fullName || username;
    const html = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Hypertube password reset</title>
    <style>
      body { font-family: 'Segoe UI', Arial, sans-serif; background: #f7f8fb; color: #1f2933; margin: 0; padding: 24px; }
      .card { max-width: 560px; margin: 0 auto; background: #fff; border-radius: 12px; padding: 28px; box-shadow: 0 8px 24px rgba(15, 23, 42, 0.08); }
      .muted { color: #6b7280; font-size: 14px; }
      .btn { display: inline-block; padding: 12px 18px; background: #2563eb; color: #fff; text-decoration: none; border-radius: 8px; font-weight: 600; }
      .meta { margin-top: 16px; font-size: 13px; color: #4b5563; }
      a { color: #2563eb; }
    </style>
  </head>
  <body>
    <div class="card">
      <h2 style="margin-top:0;margin-bottom:12px;">Password reset requested</h2>
      <p class="muted" style="margin-top:0;">Hi ${displayName},</p>
      <p>We received a request to reset the password for your Hypertube account.</p>
      <p style="margin: 20px 0;">
        <a class="btn" href="${resetLink}">Reset your password</a>
      </p>
      <p class="muted">If the button doesn't work, copy and paste this link into your browser:</p>
      <p style="word-break: break-all;"><a href="${resetLink}">${resetLink}</a></p>
      <div class="meta">
        <div>Username: ${username}</div>
        <div>Email: ${user.email}</div>
        <div>Expires: in 1 hour</div>
      </div>
      <p class="muted" style="margin-top:24px;">If you didn’t request this, you can ignore this email.</p>
    </div>
  </body>
</html>`;
    await this.mailTransporter.sendMail({
      from,
      to: user.email,
      subject: 'Hypertube password reset',
      text: `Hi ${displayName}, reset your Hypertube password: ${resetLink} (valid for 1 hour).`,
      html,
    });
  }
}
