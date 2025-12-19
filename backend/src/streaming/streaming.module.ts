import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { StreamingService } from './streaming.service';
import { StreamingMetricsService } from './streaming-metrics.service';
import { TorrentModule } from '../torrent/torrent.module';
import { SubtitlesModule } from '../subtitles/subtitles.module';
import { Movie } from '../movies/entities/movie.entity';

@Module({
	imports: [TorrentModule, SubtitlesModule, TypeOrmModule.forFeature([Movie])],
	providers: [StreamingService, StreamingMetricsService],
	exports: [StreamingService, StreamingMetricsService],
})
export class StreamingModule { }