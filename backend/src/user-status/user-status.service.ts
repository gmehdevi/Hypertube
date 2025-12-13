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
    let status = await this.statusRepository.findOne({
      where: { userId: user.id, movieId: dto.movieId },
    });
    if (!status) {
      status = this.statusRepository.create({
        userId: user.id,
        movieId: dto.movieId,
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

  async latestFavorites(limit = 50): Promise<UserMovieStatus[]> {
    return this.statusRepository.find({
      where: { favorite: true },
      order: { lastWatchedAt: 'DESC' },
      take: limit,
      relations: ['user'],
    });
  }
}
