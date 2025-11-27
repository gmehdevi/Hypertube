import { Module } from '@nestjs/common';
import { StreamingService } from './streaming.service';
import { TorrentModule } from '../torrent/torrent.module';

@Module({
  imports: [TorrentModule],
  providers: [StreamingService],
  exports: [StreamingService],
})
export class StreamingModule {}
