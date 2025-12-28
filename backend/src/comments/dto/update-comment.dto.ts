import { IsOptional, IsString, Length } from 'class-validator';
import type { CommentUpdatePayload } from '@hypertube/shared/types';

export class UpdateCommentDto implements CommentUpdatePayload {
  @IsString()
  @Length(1, 2000)
  comment!: string;

  // The API documentation mentions a "username" field in the payload
  // for comment updates. The authenticated user identity is already
  // derived from the JWT, so this field is accepted for compliance
  // but ignored by the service.
  @IsOptional()
  @IsString()
  username?: string;
}
