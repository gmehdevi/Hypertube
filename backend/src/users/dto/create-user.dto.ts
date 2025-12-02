import { IsEmail, IsOptional, IsString, Length, Matches } from 'class-validator';
import type { UserRegistrationPayload } from '@hypertube/shared/types';

export class CreateUserDto implements UserRegistrationPayload {
  @IsString()
  @Length(3, 32)
  username!: string;

  @IsEmail()
  email!: string;

  @IsString()
  @Length(8, 64)
  @Matches(/^(?=.*[A-Z])(?=.*[a-z])(?=.*\d).+$/, {
    message: 'password must contain upper, lower case letters and numbers',
  })
  password!: string;

  @IsString()
  @Length(1, 64)
  firstName!: string;

  @IsString()
  @Length(1, 64)
  lastName!: string;

  @IsOptional()
  @IsString()
  @Length(2, 8)
  preferredLanguage?: string;

  @IsOptional()
  @IsString()
  avatarUrl?: string;
}
