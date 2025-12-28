import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TorrentService } from './torrent.service';
import { TorrentSessionService } from './torrent-session.service';

@Module({
  imports: [ConfigModule],
  providers: [TorrentService, TorrentSessionService],
  exports: [TorrentService, TorrentSessionService],
})
export class TorrentModule {}
