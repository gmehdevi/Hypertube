import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UserMovieStatus } from './entities/user-movie-status.entity';
import { UpdateStatusDto } from './dto/update-status.dto';
import { User } from '../users/entities/user.entity';
import { Movie } from '../movies/entities/movie.entity';
import { isUUID } from 'class-validator';

@Injectable()
export class UserStatusService {
  constructor(
    @InjectRepository(UserMovieStatus)
    private readonly statusRepository: Repository<UserMovieStatus>,
    @InjectRepository(Movie)
    private readonly movieRepository: Repository<Movie>,
  ) {}

  async upsert(user: User, dto: UpdateStatusDto): Promise<UserMovieStatus> {
    const rawMovieId = dto.movieId;
    const normalizedMovieId = await this.normalizeMovieId(rawMovieId);

    let status: UserMovieStatus | null = null;

    if (normalizedMovieId && normalizedMovieId !== rawMovieId) {
      // Prefer an existing status row that already uses the normalized
      // movie id (i.e. the Movie entity's UUID), but fall back to any
      // legacy row that still references the raw external id. If we
      // find a legacy row, migrate it to the normalized id so future
      // lookups (and cleanup by Movie.id) stay consistent.
      status =
        (await this.statusRepository.findOne({
          where: { userId: user.id, movieId: normalizedMovieId },
        })) ||
        (await this.statusRepository.findOne({
          where: { userId: user.id, movieId: rawMovieId },
        }));

      if (status && status.movieId !== normalizedMovieId) {
        status.movieId = normalizedMovieId;
      }
    } else if (normalizedMovieId) {
      status = await this.statusRepository.findOne({
        where: { userId: user.id, movieId: normalizedMovieId },
      });
    }

    if (!status) {
      status = this.statusRepository.create({
        userId: user.id,
        movieId: normalizedMovieId || rawMovieId,
      });
      status.watchTimeSeconds = 0;
      status.watchCount = 0;
    }

    const now = new Date();

    const previousProgress = status.progressSeconds ?? 0;
    const incomingProgress =
      typeof dto.progressSeconds === 'number' && dto.progressSeconds >= 0
        ? dto.progressSeconds
        : undefined;

    if (incomingProgress !== undefined) {
      if (incomingProgress > previousProgress) {
        const delta = incomingProgress - previousProgress;
        const previousWatchTime = status.watchTimeSeconds ?? 0;
        status.watchTimeSeconds = previousWatchTime + delta;
      }
      status.progressSeconds = incomingProgress;
    }

    const incomingWatched = dto.watched;
    const wasWatched = status.watched ?? false;

    const hasProgressUpdate = incomingProgress !== undefined;

    // When we have progress information, move the decision about whether
    // the movie is "watched" entirely to the backend by comparing the
    // user's progress with the movie's known duration. The frontend's
    // watched flag is treated only as a hint here.
    if (hasProgressUpdate && dto.movieId && !wasWatched) {
      const totalSeconds = await this.getMovieDurationSeconds(dto.movieId);
      if (totalSeconds && incomingProgress! >= totalSeconds * 0.95) {
        status.watched = true;
        if (!status.completedAt) {
          status.completedAt = now;
        }
        const previousCount = status.watchCount ?? 0;
        status.watchCount = previousCount + 1;
      }
    } else if (!hasProgressUpdate && incomingWatched !== undefined) {
      // Manual toggles (e.g. explicit "mark as watched" button) still
      // honour the watched flag, but the backend records the completion
      // timestamp and watch count.
      status.watched = incomingWatched;
      if (incomingWatched && !wasWatched) {
        if (!status.completedAt) {
          status.completedAt = now;
        }
        const previousCount = status.watchCount ?? 0;
        status.watchCount = previousCount + 1;
      }
    } else if (status.watched === undefined) {
      status.watched = false;
    }

    if (dto.favorite !== undefined) {
      status.favorite = dto.favorite;
    }
    status.lastWatchedAt = now;
    return this.statusRepository.save(status);
  }

  // Resolve a stable movie identifier for status rows. When a Movie
  // entity exists for the given id/slug, we use its UUID so that
  // attachStatuses (which works with Movie.id) and cleanup (which
  // uses storagePath → Movie.id) see the same key. For catalog-only
  // movies, we keep using the raw id.
  private async normalizeMovieId(movieId?: string): Promise<string | undefined> {
    if (!movieId) return undefined;

    // Already a UUID: keep as-is, whether or not we currently have
    // a Movie row. This is the canonical identifier in the database.
    if (isUUID(movieId)) {
      return movieId;
    }

    // Try to find a persisted Movie row whose slug or imdbId matches
    // the external id used by the catalog and routes.
    const movie =
      (await this.movieRepository.findOne({
        where: { slug: movieId },
        select: ['id'],
      })) ||
      (await this.movieRepository.findOne({
        where: { imdbId: movieId },
        select: ['id'],
      }));

    if (movie?.id) {
      return movie.id;
    }

    // Fallback: use the raw id when there is no persisted Movie.
    return movieId;
  }

  private async getMovieDurationSeconds(movieId: string): Promise<number | null> {
    if (!isUUID(movieId)) {
      return null;
    }
    const movie = await this.movieRepository.findOne({
      where: { id: movieId },
      select: ['id', 'runtimeMinutes', 'durationSeconds'],
    });
    if (!movie) {
      return null;
    }
    if (typeof movie.durationSeconds === 'number' && movie.durationSeconds > 0) {
      return movie.durationSeconds;
    }
    if (typeof movie.runtimeMinutes === 'number' && movie.runtimeMinutes > 0) {
      return movie.runtimeMinutes * 60;
    }
    return null;
  }

  async forUserAndMovie(userId: string, movieId: string): Promise<UserMovieStatus | null> {
    return this.statusRepository.findOne({ where: { userId, movieId } });
  }

  async latestFavorites(limit = 50, page = 1): Promise<UserMovieStatus[]> {
    const safeLimit = Math.max(1, Math.min(limit, 200));
    const safePage = page > 0 ? page : 1;
    const skip = (safePage - 1) * safeLimit;

    return this.statusRepository.find({
      where: { favorite: true },
      order: { lastWatchedAt: 'DESC' },
      take: safeLimit,
      skip,
      relations: ['user'],
    });
  }
}
