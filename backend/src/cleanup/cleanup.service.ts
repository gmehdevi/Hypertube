import { Injectable, OnModuleInit } from '@nestjs/common';
import * as cron from 'node-cron';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs';
import * as path from 'path';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Not, IsNull } from 'typeorm';
import { Movie } from '../movies/entities/movie.entity';
import { UserMovieStatus } from '../user-status/entities/user-movie-status.entity';

@Injectable()
export class CleanupService implements OnModuleInit {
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
		//cron.schedule('0 3 * * *', () => this.handleCleanup());
		cron.schedule('* * * * *', () => this.handleCleanup()); // toutes les 1 minutes
	}

	async handleCleanup() {
		try {
			const deletedMovieDirs = new Set<string>();
			await this.cleanupDirectory(this.moviesPath, deletedMovieDirs);
		} catch (err) {
		}
	}

	private async cleanupDirectory(dir: string, deletedMovieDirs: Set<string>) {
		const entries = await fs.promises.readdir(dir, { withFileTypes: true });
		const now = Date.now();

		for (const entry of entries) {
			const fullPath = path.join(dir, entry.name);
			if (entry.isDirectory()) {
				if (entry.name === 'hls') {
					continue;
				}
				await this.cleanupDirectory(fullPath, deletedMovieDirs);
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

			//if (ageDays <= 30) {
			//	continue;
			//}

			// Try to infer a movie identifier from the file path. For torrents
			// managed by qBittorrent, the immediate subdirectory under the
			// moviesPath typically corresponds to the torrent name, which is
			// also how Internet Archive identifiers are mapped. For TMDb‑backed
			// content where we have an explicit storagePath on the Movie
			// entity, use that mapping instead.
			const movieId = await this.resolveMovieIdForPath(fullPath);

			if (movieId) {
				const hasRecentWatch = await this.hasRecentWatchForMovie(movieId, 30);
				if (!hasRecentWatch) continue;

				// If we have a movie association and the file is stale, remove the whole movie directory (including HLS).
				const relativeFromRoot = path.relative(this.moviesPath, fullPath);
				const topLevelDir = relativeFromRoot && !relativeFromRoot.startsWith('..')
					? relativeFromRoot.split(path.sep)[0]
					: null;
				// Delete the root movie directory (first segment under moviesPath) so we remove all torrent folders for the same movie.
				const movieDir = topLevelDir ? path.join(this.moviesPath, topLevelDir) : path.dirname(fullPath);
				if (deletedMovieDirs.has(movieDir)) {
					console.log(`Skipping deletion of already deleted movie directory: ${movieDir}`);
					continue;
				}

				// Guard against accidental deletion of the root moviesPath.
				if (movieDir.startsWith(this.moviesPath) && movieDir !== this.moviesPath) {
					try {
						console.log(`Deleting movie directory: ${movieDir}`);
						//await fs.promises.rm(movieDir, { recursive: true, force: true });
						deletedMovieDirs.add(movieDir);
					} catch { }
					continue;
				}
			}

			// Fallback: delete only the file when no movie association was found.
			console.log(`Deleting unassociated file: ${fullPath}`);
			//await fs.promises.unlink(fullPath);
		}
	}

	private async resolveMovieIdForPath(filePath: string): Promise<string | null> {
		// Fast path: if the first directory under moviesPath matches a movie id/slug, use it.
		const relative = path.relative(this.moviesPath, filePath);
		if (relative && !relative.startsWith('..')) {
			const parts = relative.split(path.sep).filter(Boolean);
			const firstDir = parts[0];
			if (firstDir) {
				const direct = await this.movieRepository.findOne({
					where: [{ slug: firstDir }],
					select: ['id'],
				});
				if (direct?.id) {
					return direct.id;
				}
			}
		}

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
			where: { storagePath: Not(IsNull()) },
			select: ['id', 'storagePath'],
		});
		for (const movie of moviesWithPath) {
			if (!movie.storagePath) continue;
			const storagePath = movie.storagePath;
			const storageDir = path.dirname(storagePath);
			if (filePath.startsWith(storagePath)) {
				return movie.id;
			}
			if (filePath.startsWith(storageDir + path.sep)) {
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
