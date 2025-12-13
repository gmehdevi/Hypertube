import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import * as cron from 'node-cron';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs';
import * as path from 'path';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Movie } from '../movies/entities/movie.entity';
import { UserMovieStatus } from '../user-status/entities/user-movie-status.entity';

@Injectable()
export class CleanupService implements OnModuleInit {
  private readonly logger = new Logger(CleanupService.name);
  private readonly moviesPath: string;

  constructor(
    private readonly configService: ConfigService,
    @InjectRepository(Movie)
    private readonly movieRepository: Repository<Movie>,
    @InjectRepository(UserMovieStatus)
    private readonly statusRepository: Repository<UserMovieStatus>,
  ) {
    this.moviesPath = this.configService.get<string>('MOVIES_PATH', '/var/movies');
  }

  onModuleInit() {
    cron.schedule('0 3 * * *', () => this.handleCleanup());
  }

  async handleCleanup() {
    this.logger.log(`Cleanup job scanning ${this.moviesPath}`);
    try {
      await this.cleanupDirectory(this.moviesPath);
    } catch (err) {
      this.logger.error('Cleanup job failed', err as Error);
    }
  }

  private async cleanupDirectory(dir: string) {
    const entries = await fs.promises.readdir(dir, { withFileTypes: true });
    const now = Date.now();

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await this.cleanupDirectory(fullPath);
        // Remove empty directories to keep the tree tidy.
        try {
          const remaining = await fs.promises.readdir(fullPath);
          if (!remaining.length) {
            await fs.promises.rmdir(fullPath);
          }
        } catch {
          // ignore directory removal errors
        }
        continue;
      }

      if (!entry.isFile()) continue;

      const stat = await fs.promises.stat(fullPath);
      const ageDays = (now - stat.mtimeMs) / (1000 * 60 * 60 * 24);
      if (ageDays <= 30) {
        continue;
      }

      // Try to infer a movie identifier from the file path. For torrents
      // managed by qBittorrent, the immediate subdirectory under the
      // moviesPath typically corresponds to the torrent name, which is
      // also how Internet Archive identifiers are mapped. For TMDb‑backed
      // content where we have an explicit storagePath on the Movie
      // entity, use that mapping instead.
      const movieId = await this.resolveMovieIdForPath(fullPath);

      if (movieId) {
        const hasRecentWatch = await this.hasRecentWatchForMovie(movieId, 30);
        if (hasRecentWatch) {
          // Keep files for movies that have been watched in the last 30 days.
          continue;
        }
      }

      this.logger.warn(`Removing stale movie file: ${fullPath}`);
      await fs.promises.unlink(fullPath);
    }
  }

  private async resolveMovieIdForPath(filePath: string): Promise<string | null> {
    // Highest precedence: movies that explicitly record a storagePath.
    const movieByStorage = await this.movieRepository.findOne({
      where: { storagePath: filePath },
      select: ['id'],
    });
    if (movieByStorage) {
      return movieByStorage.id;
    }

    // Fallback: try to match on directory-based conventions. We look
    // for a movie whose storagePath is a prefix of the given filePath.
    const moviesWithPath = await this.movieRepository.find({
      where: { storagePath: this.movieRepository.manager.not(null) as any },
      select: ['id', 'storagePath'],
    });
    for (const movie of moviesWithPath) {
      if (movie.storagePath && filePath.startsWith(movie.storagePath)) {
        return movie.id;
      }
    }

    return null;
  }

  private async hasRecentWatchForMovie(movieId: string, days: number): Promise<boolean> {
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const status = await this.statusRepository.findOne({
      where: { movieId },
      select: ['lastWatchedAt'],
    });
    if (!status?.lastWatchedAt) {
      return false;
    }
    return status.lastWatchedAt >= cutoff;
  }
}
