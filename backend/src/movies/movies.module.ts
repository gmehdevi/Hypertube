// src/movies/movies.module.ts
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule } from '@nestjs/config';
import { Movie } from './entities/movie.entity';
import { UserMovieStatus } from '../user-status/entities/user-movie-status.entity';
import { MoviesService } from './movies.service';
import { MoviesController } from './movies.controller';
import { StreamingModule } from '../streaming/streaming.module';
import { SubtitlesModule } from '../subtitles/subtitles.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Movie, UserMovieStatus]),
    ConfigModule,
    StreamingModule,
    SubtitlesModule,
  ],
  providers: [MoviesService],
  controllers: [MoviesController],
  exports: [MoviesService],
})
export class MoviesModule {}
