import { IsEmail } from 'class-validator';
import type { PasswordResetRequestPayload } from '@hypertube/shared/types';

export class ForgotPasswordDto implements PasswordResetRequestPayload {
  @IsEmail()
  email!: string;
}
