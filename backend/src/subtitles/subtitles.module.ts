// src/subtitles/subtitles.module.ts
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule } from '@nestjs/config';
import { Movie } from '../movies/entities/movie.entity';
import { SubtitlesService } from './subtitles.service';

@Module({
  imports: [
    ConfigModule,
    TypeOrmModule.forFeature([Movie]),
  ],
  providers: [SubtitlesService],
  exports: [SubtitlesService], 
})
export class SubtitlesModule {}
