// src/subtitles/subtitles.module.ts
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule } from '@nestjs/config';
import { Movie } from '../movies/entities/movie.entity';
import { SubtitlesService } from './subtitles.service';

@Module({
  imports: [
    ConfigModule,                 // for ConfigService
    TypeOrmModule.forFeature([Movie]), // SubtitlesService uses Movie repository
  ],
  providers: [SubtitlesService],
  exports: [SubtitlesService],    // <— so MoviesModule can use it
})
export class SubtitlesModule {}
