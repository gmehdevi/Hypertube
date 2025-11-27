import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MoviesService } from './movies.service';
import { MoviesController } from './movies.controller';
import { Movie } from './entities/movie.entity';
import { UserMovieStatus } from '../user-status/entities/user-movie-status.entity';
import { StreamingModule } from '../streaming/streaming.module';
import { SubtitlesModule } from '../subtitles/subtitles.module';

@Module({
  imports: [TypeOrmModule.forFeature([Movie, UserMovieStatus]), StreamingModule, SubtitlesModule],
  controllers: [MoviesController],
  providers: [MoviesService],
  exports: [MoviesService],
})
export class MoviesModule {}
