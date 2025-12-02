import { Transform } from 'class-transformer';
import { IsEmail, IsOptional, IsString, Length, Matches } from 'class-validator';
import type { UserUpdatePayload } from '@hypertube/shared/types';

const toUndefinedIfEmpty = ({ value }: { value: any }) => {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string' && value.trim() === '') return undefined;
  return value;
};

export class UpdateUserDto implements UserUpdatePayload {
  @IsOptional()
  @Transform(toUndefinedIfEmpty)
  @IsString()
  @Length(3, 32)
  username?: string;

  @IsOptional()
  @Transform(toUndefinedIfEmpty)
  @IsEmail()
  email?: string;

  @IsOptional()
  @Transform(toUndefinedIfEmpty)
  @IsString()
  @Length(8, 64)
  @Matches(/^(?=.*[A-Z])(?=.*[a-z])(?=.*\d).+$/, {
    message: 'password must contain upper, lower case letters and numbers',
  })
  password?: string;

  @IsOptional()
  @Transform(toUndefinedIfEmpty)
  @IsString()
  @Length(1, 64)
  firstName?: string;

  @IsOptional()
  @Transform(toUndefinedIfEmpty)
  @IsString()
  @Length(1, 64)
  lastName?: string;

  @IsOptional()
  @Transform(toUndefinedIfEmpty)
  @IsString()
  @Length(2, 8)
  preferredLanguage?: string;

  @IsOptional()
  @Transform(toUndefinedIfEmpty)
  @IsString()
  avatarUrl?: string | null;

  @IsOptional()
  @Transform(toUndefinedIfEmpty)
  @IsString()
  @Length(0, 280)
  bio?: string | null;
}
