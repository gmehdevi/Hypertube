import { Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy } from 'passport-github2';
import { ConfigService } from '@nestjs/config';
import { AuthService } from '../auth.service';

@Injectable()
export class GithubStrategy extends PassportStrategy(Strategy, 'github') {
  constructor(private readonly configService: ConfigService, private readonly authService: AuthService) {
    super({
      clientID: configService.get<string>('GITHUB_CLIENT_ID') || '',
      clientSecret: configService.get<string>('GITHUB_CLIENT_SECRET') || '',
      callbackURL:
        configService.get<string>('GITHUB_CALLBACK_URL') || 'http://localhost:3000/v1/auth/github/callback',
      scope: ['user:email'],
      passReqToCallback: false,
    });
  }

  async validate(accessToken: string, refreshToken: string, profile: any) {
    const email = profile?.emails?.[0]?.value;
    const username = profile?.username || profile?.displayName || email || `github${profile?.id}`;
    const fullName: string | undefined = profile?.displayName || profile?._json?.name;
    let firstName: string | undefined;
    let lastName: string | undefined;
    if (fullName) {
      const parts = String(fullName).split(' ');
      firstName = parts[0];
      lastName = parts.slice(1).join(' ') || undefined;
    }
    return this.authService.handleOAuthLogin('github', {
      id: profile?.id,
      email,
      username,
      firstName,
      lastName,
      avatarUrl: profile?.photos?.[0]?.value,
      accessToken,
      refreshToken,
    });
  }
}

