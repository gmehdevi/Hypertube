import { IsString, Length } from 'class-validator';
import type { PasswordResetPayload } from '@hypertube/shared/types';

export class ResetPasswordDto implements PasswordResetPayload {
  @IsString()
  token!: string;

  @IsString()
  @Length(8, 64)
  newPassword!: string;
}
