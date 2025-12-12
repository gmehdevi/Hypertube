import { IsBoolean, IsIn, IsNumber, IsOptional, IsString, Max, Min } from 'class-validator';
import { Transform } from 'class-transformer';

export class QueryMoviesDto {
  @IsOptional()
  @Transform(({ value }) => parseInt(value, 10))
  @IsNumber()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Transform(({ value }) => parseInt(value, 10))
  @IsNumber()
  @Min(1)
  @Max(50)
  pageSize?: number = 18;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsIn(['tmdb', 'archive', 'both'])
  source?: 'tmdb' | 'archive' | 'both' = 'both';

  @IsOptional()
  @IsIn(['title', 'year', 'rating'])
  sortBy?: 'title' | 'year' | 'rating' = 'title';

  @IsOptional()
  @IsIn(['ASC', 'DESC'])
  order?: 'ASC' | 'DESC' = 'ASC';

  @IsOptional()
  @IsString()
  lang?: string;

  @IsOptional()
  @Transform(({ value }) => (value !== undefined && value !== null ? parseInt(value, 10) : undefined))
  @IsNumber()
  @Min(0)
  minYear?: number;

  @IsOptional()
  @Transform(({ value }) => (value !== undefined && value !== null ? parseInt(value, 10) : undefined))
  @IsNumber()
  @Min(0)
  maxYear?: number;

  @IsOptional()
  @Transform(({ value }) => (value !== undefined && value !== null ? parseFloat(value) : undefined))
  @IsNumber()
  @Min(0)
  @Max(10)
  minRating?: number;

  @IsOptional()
  @IsString()
  genre?: string;

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  favoritesOnly?: boolean;
}
