import { IsString } from 'class-validator';
import type { CommentCreatePayload } from '@hypertube/shared/types';
import { UpdateCommentDto } from './update-comment.dto';

export class CreateCommentDto extends UpdateCommentDto implements CommentCreatePayload {
  @IsString()
  movieId!: string;
}
