import { Repository } from 'typeorm';
import { Movie } from './entities/movie.entity';
import { CreateMovieDto } from './dto/create-movie.dto';
import { QueryMoviesDto } from './dto/query-movies.dto';
import type { Paginated } from '@hypertube/shared/types';
export declare class MoviesService {
    private readonly moviesRepository;
    constructor(moviesRepository: Repository<Movie>);
    create(dto: CreateMovieDto): Promise<Movie>;
    findAll(query: QueryMoviesDto): Promise<Paginated<Movie>>;
    findOne(id: string): Promise<Movie>;
}
