export declare class QueryMoviesDto {
    page?: number;
    pageSize?: number;
    search?: string;
    sortBy?: 'title' | 'year' | 'rating';
    order?: 'ASC' | 'DESC';
}
