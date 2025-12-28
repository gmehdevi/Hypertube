import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { UserMovieStatus } from './entities/user-movie-status.entity';
import { Movie } from '../movies/entities/movie.entity';
import { UserStatsDto } from './dto/user-stats.dto';
import { isUUID } from 'class-validator';
import { MoviesCatalogService } from '../movies/movies-catalog.service';

@Injectable()
export class UserStatsService {
  constructor(
    @InjectRepository(UserMovieStatus)
    private readonly statusRepository: Repository<UserMovieStatus>,
    @InjectRepository(Movie)
    private readonly movieRepository: Repository<Movie>,
    private readonly catalog: MoviesCatalogService,
  ) {}

  async forUser(userId: string): Promise<UserStatsDto> {
    const statuses = await this.statusRepository.find({
      where: { userId },
    });

    if (!statuses.length) {
      return {
        totalWatchTimeSeconds: 0,
        completedMoviesCount: 0,
        rewatchCount: 0,
        topGenres: [],
        recentMovies: [],
      };
    }

    const movieIds = Array.from(new Set(statuses.map((s) => s.movieId))).filter(Boolean);

    // Only query the movies table for IDs that are real UUIDs.
    const dbMovieIds = movieIds.filter((id) => isUUID(id));
    const movies = dbMovieIds.length
      ? await this.movieRepository.find({
          where: { id: In(dbMovieIds as string[]) },
        })
      : [];
    const movieMap = new Map(movies.map((m) => [m.id, m]));

    let totalWatchTimeSeconds = 0;
    let completedMoviesCount = 0;
    let rewatchCount = 0;
    const genreSeconds = new Map<string, number>();

    statuses.forEach((status) => {
      const watchTime = status.watchTimeSeconds ?? 0;
      totalWatchTimeSeconds += watchTime;

      const count = status.watchCount ?? 0;
      if (count > 0) {
        completedMoviesCount += 1;
        if (count > 1) {
          rewatchCount += count - 1;
        }
      }

      const movie = movieMap.get(status.movieId);
      if (movie?.genres?.length && watchTime > 0) {
        movie.genres.forEach((g) => {
          const key = g.trim();
          if (!key) return;
          const prev = genreSeconds.get(key) ?? 0;
          genreSeconds.set(key, prev + watchTime);
        });
      }
    });

    const topGenres = Array.from(genreSeconds.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([genre, seconds]) => ({ genre, seconds }));

    const recentStatuses = statuses
      .filter((s) => s.lastWatchedAt)
      .sort(
        (a, b) =>
          (b.lastWatchedAt?.getTime() || 0) - (a.lastWatchedAt?.getTime() || 0),
      )
      .slice(0, 10);

    const recentIdsNeedingLookup = Array.from(
      new Set(
        recentStatuses
          .map((s) => s.movieId)
          .filter((id) => !!id && !movieMap.has(id)),
      ),
    );

    const catalogMovies = new Map<string, Movie>();
    for (const id of recentIdsNeedingLookup) {
      const fromCatalog = await this.catalog.resolveById(id);
      if (fromCatalog) {
        catalogMovies.set(id, fromCatalog);
      }
    }

    const recentMovies = recentStatuses.map((status) => {
      const movie = movieMap.get(status.movieId) || catalogMovies.get(status.movieId);
      return {
        movieId: status.movieId,
        title: movie?.title || status.movieId,
        posterUrl: movie?.posterUrl || null,
        lastWatchedAt: status.lastWatchedAt!.toISOString(),
        progressSeconds: status.progressSeconds ?? null,
        watched: status.watched ?? false,
      };
    });

    return {
      totalWatchTimeSeconds,
      completedMoviesCount,
      rewatchCount,
      topGenres,
      recentMovies,
    };
  }
}
