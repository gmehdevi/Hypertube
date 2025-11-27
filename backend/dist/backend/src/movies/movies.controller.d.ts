import { MoviesService } from './movies.service';
import { CreateMovieDto } from './dto/create-movie.dto';
import { QueryMoviesDto } from './dto/query-movies.dto';
export declare class MoviesController {
    private readonly moviesService;
    constructor(moviesService: MoviesService);
    create(dto: CreateMovieDto): Promise<import("./entities/movie.entity").Movie>;
    findAll(query: QueryMoviesDto): Promise<import("@hypertube/shared/types").Paginated<import("./entities/movie.entity").Movie>>;
    findOne(id: string): Promise<import("./entities/movie.entity").Movie>;
    stream(id: string): {
        id: string;
        status: string;
    };
    getSubtitle(id: string, lang: string): {
        id: string;
        lang: string;
        url: null;
    };
}
