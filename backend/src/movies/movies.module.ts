import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule } from '@nestjs/config';
import { Movie } from './entities/movie.entity';
import { UserMovieStatus } from '../user-status/entities/user-movie-status.entity';
import { MoviesService } from './movies.service';
import { MoviesController } from './movies.controller';
import { StreamingModule } from '../streaming/streaming.module';
import { SubtitlesModule } from '../subtitles/subtitles.module';
import { TorrentModule } from '../torrent/torrent.module';
import { MoviesCatalogService } from './movies-catalog.service';
import { MovieTorrentsService } from './movie-torrents.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Movie, UserMovieStatus]),
    ConfigModule,
    StreamingModule,
    TorrentModule,
    forwardRef(() => SubtitlesModule),
  ],
  providers: [MoviesService, MoviesCatalogService, MovieTorrentsService],
  controllers: [MoviesController],
  exports: [MoviesService, MoviesCatalogService],
})
export class MoviesModule {}
