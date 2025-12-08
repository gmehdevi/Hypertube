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
    }
    status.watched = dto.watched ?? status.watched ?? false;
    if (dto.favorite !== undefined) {
      status.favorite = dto.favorite;
    }
    if (dto.progressSeconds !== undefined) {
      status.progressSeconds = dto.progressSeconds;
    }
    status.lastWatchedAt = new Date();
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
