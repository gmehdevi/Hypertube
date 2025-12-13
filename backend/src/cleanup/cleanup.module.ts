import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CleanupService } from './cleanup.service';
import { Movie } from '../movies/entities/movie.entity';
import { UserMovieStatus } from '../user-status/entities/user-movie-status.entity';

@Module({
  imports: [ConfigModule, TypeOrmModule.forFeature([Movie, UserMovieStatus])],
  providers: [CleanupService],
})
export class CleanupModule {}
