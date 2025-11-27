import { IsOptional, IsString, Length } from 'class-validator';

export class CreateCommentDto {
  @IsOptional()
  @IsString()
  movieId?: string;

  @IsString()
  @Length(1, 2000)
  content!: string;
}
