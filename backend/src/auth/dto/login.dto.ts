import { IsBoolean, IsOptional, IsString, Length } from 'class-validator';
import type { LoginPayload } from '@hypertube/shared/types';

export class LoginDto implements LoginPayload {
  @IsString()
  @Length(3, 128)
  usernameOrEmail!: string;

  @IsString()
  @Length(8, 64)
  password!: string;

  @IsOptional()
  @IsBoolean()
  rememberMe?: boolean;
}
