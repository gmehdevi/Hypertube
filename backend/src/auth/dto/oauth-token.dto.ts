import { IsOptional, IsString } from 'class-validator';
import { Expose } from 'class-transformer';

export class OAuthTokenDto {
  @IsString()
  @Expose({ name: 'grant_type' })
  grantType!: string;

  @IsString()
  @Expose({ name: 'client_id' })
  clientId!: string;

  @IsString()
  @Expose({ name: 'client_secret' })
  clientSecret!: string;

  @IsOptional()
  @IsString()
  username?: string;

  @IsOptional()
  @IsString()
  password?: string;

  @IsOptional()
  @IsString()
  refreshToken?: string;

  @IsOptional()
  @IsString()
  scope?: string;
}
