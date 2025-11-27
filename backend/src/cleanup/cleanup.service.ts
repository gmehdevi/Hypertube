import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import * as cron from 'node-cron';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs';
import * as path from 'path';

@Injectable()
export class CleanupService implements OnModuleInit {
  private readonly logger = new Logger(CleanupService.name);
  private readonly moviesPath: string;

  constructor(private readonly configService: ConfigService) {
    this.moviesPath = this.configService.get<string>('MOVIES_PATH', '/var/movies');
  }

  onModuleInit() {
    // Run daily at 3am; in production we'd scan for files older than 30 days and remove stale ones.
    cron.schedule('0 3 * * *', () => this.handleCleanup());
  }

  async handleCleanup() {
    this.logger.log(`Cleanup job scanning ${this.moviesPath}`);
    try {
      const entries = await fs.promises.readdir(this.moviesPath, { withFileTypes: true });
      const now = Date.now();
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        const fullPath = path.join(this.moviesPath, entry.name);
        const stat = await fs.promises.stat(fullPath);
        const ageDays = (now - stat.mtimeMs) / (1000 * 60 * 60 * 24);
        if (ageDays > 30) {
          this.logger.warn(`Removing stale file: ${fullPath}`);
          await fs.promises.unlink(fullPath);
        }
      }
    } catch (err) {
      this.logger.error('Cleanup job failed', err as Error);
    }
  }
}
