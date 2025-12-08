import { IsBoolean, IsNumber, IsOptional, IsUUID, Min } from 'class-validator';

export class UpdateStatusDto {
  @IsOptional()
  @IsUUID()
  movieId?: string;

  @IsOptional()
  @IsBoolean()
  watched?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(0)
  progressSeconds?: number;

  @IsOptional()
  @IsBoolean()
  favorite?: boolean;
}
