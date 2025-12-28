import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserMovieStatus } from './entities/user-movie-status.entity';
import { UserStatusService } from './user-status.service';
import { UserStatusController } from './user-status.controller';
import { UserStatsService } from './user-stats.service';
import { Movie } from '../movies/entities/movie.entity';
import { MoviesModule } from '../movies/movies.module';

@Module({
  imports: [TypeOrmModule.forFeature([UserMovieStatus, Movie]), MoviesModule],
  providers: [UserStatusService, UserStatsService],
  controllers: [UserStatusController],
  exports: [UserStatusService, UserStatsService],
})
export class UserStatusModule {}
