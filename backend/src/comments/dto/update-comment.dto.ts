import { IsString, Length } from 'class-validator';
import type { CommentUpdatePayload } from '@hypertube/shared/types';

export class UpdateCommentDto implements CommentUpdatePayload {
  @IsString()
  @Length(1, 2000)
  content!: string;
}
