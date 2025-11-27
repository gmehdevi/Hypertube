import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TorrentService } from './torrent.service';

@Module({
  imports: [ConfigModule],
  providers: [TorrentService],
  exports: [TorrentService],
})
export class TorrentModule {}
