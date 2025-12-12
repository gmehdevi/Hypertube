import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UserMovieStatus } from './entities/user-movie-status.entity';
import { UpdateStatusDto } from './dto/update-status.dto';
import { User } from '../users/entities/user.entity';

@Injectable()
export class UserStatusService {
  constructor(
    @InjectRepository(UserMovieStatus)
    private readonly statusRepository: Repository<UserMovieStatus>,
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
    const isNowCompleted = incomingWatched === true;

    if (isNowCompleted && !wasWatched) {
      status.watched = true;
      if (!status.completedAt) {
        status.completedAt = now;
      }
      const previousCount = status.watchCount ?? 0;
      status.watchCount = previousCount + 1;
    } else if (incomingWatched !== undefined) {
      status.watched = incomingWatched;
    } else if (status.watched === undefined) {
      status.watched = false;
    }

    if (dto.favorite !== undefined) {
      status.favorite = dto.favorite;
    }
    status.lastWatchedAt = now;
    return this.statusRepository.save(status);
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
