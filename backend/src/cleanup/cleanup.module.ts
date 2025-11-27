import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { CleanupService } from './cleanup.service';

@Module({
  imports: [ConfigModule],
  providers: [CleanupService],
})
export class CleanupModule {}
