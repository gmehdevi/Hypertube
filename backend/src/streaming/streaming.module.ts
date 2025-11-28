import { Module } from '@nestjs/common';
import { StreamingService } from './streaming.service';
import { TorrentModule } from '../torrent/torrent.module';
import { SubtitlesModule } from '../subtitles/subtitles.module';

@Module({
  imports: [TorrentModule, SubtitlesModule],
  providers: [StreamingService],
  exports: [StreamingService],
})
export class StreamingModule {}
