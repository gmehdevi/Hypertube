import { Injectable, Logger } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy } from 'passport-42';
import { ConfigService } from '@nestjs/config';
import { AuthService } from '../auth.service';

@Injectable()
export class FortyTwoStrategy extends PassportStrategy(Strategy, '42') {
  private readonly logger = new Logger(FortyTwoStrategy.name);

  constructor(private readonly configService: ConfigService, private readonly authService: AuthService) {
    super({
      clientID: configService.get<string>('OAUTH42_CLIENT_ID') || '',
      clientSecret: configService.get<string>('OAUTH42_CLIENT_SECRET') || '',
      callbackURL:
        configService.get<string>('OAUTH42_CALLBACK_URL') || 'http://localhost:3000/v1/auth/42/callback',
      scope: ['public'],
      passReqToCallback: false,
    });
  }

  async validate(accessToken: string, refreshToken: string, profile: any) {
    const raw = profile?._json ?? profile;
    const photo =
      raw?.image?.versions?.medium ||
      raw?.image?.link ||
      profile?.photos?.[0]?.value ||
      raw?.image_url_2x ||
      raw?.image_url ||
      undefined;

    return this.authService.handleOAuthLogin('42', {
      id: profile?.id,
      email: profile?.emails?.[0]?.value,
      username: profile?.username || profile?.login,
      firstName: profile?.name?.givenName,
      lastName: profile?.name?.familyName,
      avatarUrl: photo,
      accessToken,
      refreshToken,
    });
  }
}
