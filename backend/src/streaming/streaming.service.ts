import { Injectable, Logger, HttpException, HttpStatus, OnModuleDestroy } from '@nestjs/common';
import { Response } from 'express';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { isUUID } from 'class-validator';
import { Movie } from '../movies/entities/movie.entity';
import { TorrentService } from '../torrent/torrent.service';
import { SubtitlesService } from '../subtitles/subtitles.service';
import * as fs from 'fs';
import * as path from 'path';
import { spawn, ChildProcessWithoutNullStreams } from 'child_process';

type HlsSession = {
	key: string;
	filePath: string;
	dir: string;
	manifestPath: string;
	ffmpeg: ChildProcessWithoutNullStreams | null;
	lastAccess: number;
};

const HLS_SESSION_TTL_MS = 2 * 60 * 1000; // 2 minutes of inactivity

@Injectable()
export class StreamingService implements OnModuleDestroy {
	private readonly logger = new Logger(StreamingService.name);
	private readonly hlsSessions = new Map<string, HlsSession>();
	private readonly durationCache = new Map<string, number>();
	private cleanupTimer: NodeJS.Timeout;

	constructor(
		private readonly torrentService: TorrentService,
		private readonly subs: SubtitlesService,
		@InjectRepository(Movie)
		private readonly movieRepository: Repository<Movie>,
	) {
		this.cleanupTimer = setInterval(() => {
			this.cleanupStaleHlsSessions().catch((err) =>
				this.logger.debug(`cleanupStaleHlsSessions error: ${err?.message || err}`),
			);
		}, 60_000);
	}

	onModuleDestroy() {
		clearInterval(this.cleanupTimer);
		for (const session of this.hlsSessions.values()) {
			try {
				session.ffmpeg?.kill('SIGKILL');
			} catch { }
		}
		this.hlsSessions.clear();
		this.durationCache.clear();
	}


	// Let Movie and Torrent Service handle source selection and
	// allow Stream service to focus on streaming from a given source
	async stream(
		movie: Movie,
		res: Response,
		range?: string,
		torrentHash?: string,
		startAtSeconds?: number,// playback
	) {
		this.logger.log(
			`Streaming requested movie=${movie.id} title="${movie.title}" ` +
			`torrents=${movie.torrents?.length || 0} range=${range || 'full'} ` +
			`hash=${torrentHash || 'n/a'} resumeAt=${startAtSeconds ?? 0}s`,
		);

		if (!torrentHash) {
			this.logger.debug(`No active torrent for movie=${movie.id}`);
			if (!res.headersSent) {
				res.status(404).end();
			}
			return;
		}

		// Attendre qu'un fichier soit disponible pour le streaming.
		const filePath = await this.torrentService.waitForPlayableFile(torrentHash, 20);
		if (!filePath) {
			if (!res.headersSent) {
				res.status(404).end();
			}
			return;
		}

		// Update movie storagePath so we can delete it 30 days after last watched
		// more practical to place it here after we know what file is being used
		await this.rememberStoragePath(movie, filePath).catch((err: any) => {
			this.logger.debug(
				`Failed to remember storagePath for movie=${movie.id}: ${err?.message || String(err)}`,
			);
		});

		this.logger.log(`Streaming from file movie=${movie.id} path=${filePath}`);
		return this.streamFromFfmpeg(filePath, res, range, startAtSeconds);
	}

	async streamHlsManifest(
		movie: Movie,
		res: Response,
		torrentHash?: string,
		torrentIndex?: number,
		authToken?: string,
	) {
		if (!torrentHash) {
			this.logger.debug(`streamHlsManifest: no active torrent for movie=${movie.id}`);
			return res.status(404).end();
		}

		try {
			const filePath = await this.torrentService.waitForPlayableFile(torrentHash, 20);
			if (!filePath) {
				throw new HttpException(
					'Torrent is still starting or has no playable video file yet. Please wait a bit and try again.',
					HttpStatus.NO_CONTENT,
				);
			}

			const sessionKey = `${movie.id}-${torrentHash}`;
			const session = await this.ensureHlsSession(sessionKey, filePath);
			await this.waitForFile(session.manifestPath, 60_000);
			// Ensure the first segment exists before serving the manifest to reduce initial 404s.
			const firstSegment = path.join(session.dir, 'segment_00000.ts');
			try {
				await this.waitForFile(firstSegment, 60_000);
			} catch (waitErr) {
				if (!session.ffmpeg) {
					this.logger.warn(
						`streamHlsManifest: first segment missing, restarting HLS pipeline key=${sessionKey}`,
					);
					const restarted = await this.restartHlsPipeline(session);
					await this.waitForFile(restarted.manifestPath, 60_000);
					await this.waitForFile(firstSegment, 60_000);
				} else {
					throw waitErr;
				}
			}

			const raw = await fs.promises.readFile(session.manifestPath, 'utf8');
			// If ffmpeg has finished, append EXT-X-ENDLIST so players know the stream is complete.
			const ffmpegDone = !session.ffmpeg || session.ffmpeg.exitCode !== null;
			const manifestWithEnd = ffmpegDone && !raw.includes('#EXT-X-ENDLIST')
				? raw.trimEnd() + '\n#EXT-X-ENDLIST\n'
				: raw;
			const qs = new URLSearchParams();
			if (authToken) qs.set('token', authToken);
			if (typeof torrentIndex === 'number') qs.set('torrentIndex', String(torrentIndex));
			const querySuffix = qs.toString();
			const manifest = querySuffix
				? manifestWithEnd.replace(/^(.*segment_\d+\.ts)$/gm, `$1?${querySuffix}`)
				: manifestWithEnd;

			res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
			res.setHeader('Cache-Control', 'no-cache');
			res.status(200).send(manifest);

			session.lastAccess = Date.now();
		} catch (err: any) {
			this.logger.error(
				`streamHlsManifest failed movie=${movie.id} hash=${torrentHash}: ${err?.message || err}`,
			);
			if (!res.headersSent) {
				res.status(500).send('HLS manifest error');
			}
		}
	}

	async streamHlsSegment(
		movie: Movie,
		segmentName: string,
		res: Response,
		torrentHash?: string,
	) {
		if (!torrentHash) {
			this.logger.debug(
				`streamHlsSegment: no active torrent for movie=${movie.id} segment=${segmentName}`,
			);
			return res.status(404).end();
		}

		try {
			const filePath = await this.torrentService.waitForPlayableFile(torrentHash, 10);
			if (!filePath) {
				return res.status(404).end();
			}

			const sessionKey = `${movie.id}-${torrentHash}`;
			let session = await this.ensureHlsSession(sessionKey, filePath);
			const segmentPath = path.join(session.dir, segmentName);

			try {
				await this.waitForFile(segmentPath, 15_000);
			} catch (waitErr) {
				// If we reused old artifacts and no ffmpeg is running, restart the pipeline and retry once.
				if (!session.ffmpeg) {
					this.logger.warn(
						`streamHlsSegment: missing ${segmentName}, restarting HLS pipeline key=${sessionKey}`,
					);
					session = await this.restartHlsPipeline(session);
					await this.waitForFile(segmentPath, 30_000);
				} else {
					throw waitErr;
				}
			}

			const stat = await fs.promises.stat(segmentPath);
			res.writeHead(200, {
				'Content-Type': 'video/mp2t',
				'Content-Length': stat.size,
				'Cache-Control': 'no-cache',
			});
			fs.createReadStream(segmentPath).pipe(res);
			session.lastAccess = Date.now();
		} catch (err: any) {
			this.logger.debug(
				`streamHlsSegment: segment not ready segment=${segmentName} err=${err?.message || err}`,
			);
			if (!res.headersSent) res.status(404).end();
		}
	}

	private async streamFromFfmpeg(
		filePath: string,
		res: Response,
		range?: string,
		startAtSeconds?: number,
	) {
		this.logger.log(
			`Starting ffmpeg streaming: ${filePath} startAt=${startAtSeconds ?? 0}s`,
		);

		const args = ['-i', filePath];

		// Si on a une position de démarrage (resume), l'utiliser
		if (startAtSeconds && startAtSeconds > 0) {
			args.push('-ss', startAtSeconds.toString());
		}

		// Support des Range requests avec calcul précis via ffprobe
		if (range && !startAtSeconds) {
			const match = range.match(/bytes=(\d+)-/);
			if (match) {
				const startByte = parseInt(match[1], 10);

				// Obtenir la durée et la taille du fichier avec ffprobe
				try {
					const seekSeconds = await this.calculateSeekPosition(filePath, startByte);
					if (seekSeconds > 0) {
						this.logger.log(`Range seek: starting at ${seekSeconds.toFixed(2)}s for byte ${startByte}`);
						args.push('-ss', seekSeconds.toString());
					}
				} catch (err: any) {
					this.logger.warn(`Failed to calculate seek position: ${err?.message || String(err)}, using approximation`);
					// Fallback sur l'approximation
					const estimatedSeconds = Math.floor(startByte / (1024 * 1024));
					if (estimatedSeconds > 0) {
						args.push('-ss', estimatedSeconds.toString());
					}
				}
			}
		}

		args.push(
			'-c:v', 'libx264',
			'-preset', 'ultrafast',
			'-crf', '23',
			'-c:a', 'aac',
			'-b:a', '128k',
			// Flags pour le streaming progressif MP4
			'-movflags', 'frag_keyframe+empty_moov+default_base_moof',
			'-f', 'mp4',
			'pipe:1' // Sortie vers stdout
		);

		const ffmpeg = spawn('ffmpeg', args);
		// If client interrupts we need to know
		let killedByClient = false;

		// Headers pour streaming MP4
		res.writeHead(200, {
			'Content-Type': 'video/mp4',
			'Accept-Ranges': 'none', // Pas de Range support pour le moment
			'Transfer-Encoding': 'chunked',
		});

		// Pipe stdout de ffmpeg vers la réponse HTTP
		ffmpeg.stdout.pipe(res);

		// Logger les erreurs stderr
		ffmpeg.stderr.on('data', (data) => {
			const message = data.toString();
			// Filtrer les messages de progression ffmpeg (trop verbeux)
			if (!message.includes('frame=') && !message.includes('time=')) {
				this.logger.debug(`ffmpeg: ${message}`);
			}
		});

		ffmpeg.on('error', (error) => {
			this.logger.error(`ffmpeg process error: ${error.message}`);
			if (!res.headersSent) {
				res.status(500).send('Streaming error');
			}
		});

		ffmpeg.on('close', (code) => {
			// client disconnected is fine
			if (killedByClient) {
				this.logger.debug(`ffmpeg process terminated after client disconnect file=${filePath} code=${code}`);
				return;
			}
			if (code !== 0) {
				this.logger.error(`ffmpeg exited with code ${code}`);
			} else {
				this.logger.log(`ffmpeg conversion completed: ${filePath}`);
			}
		});

		// Si le client ferme la connexion, tuer ffmpeg
		res.on('close', () => {
			this.logger.debug('Client closed connection, killing ffmpeg');
			killedByClient = true;
			ffmpeg.kill('SIGKILL');
		});
	}

	private buildHlsArgs(filePath: string, dir: string, manifestPath: string): string[] {
		return [
			'-i', filePath,
			'-preset', 'ultrafast',
			'-c:v', 'libx264',
			'-c:a', 'aac',
			'-b:a', '128k',
			'-hls_time', '4',
			'-hls_list_size', '0',
			'-hls_playlist_type', 'event',
			'-hls_flags', 'independent_segments',
			'-hls_base_url', 'stream/',
			'-hls_segment_filename', path.join(dir, 'segment_%05d.ts'),
			manifestPath,
		];
	}

	private startHlsPipeline(key: string, filePath: string, dir: string, manifestPath: string): HlsSession {
		const args = this.buildHlsArgs(filePath, dir, manifestPath);
		this.logger.log(`Starting HLS pipeline key=${key} input=${filePath}`);
		const ffmpeg = spawn('ffmpeg', args);

		ffmpeg.stderr.on('data', (data) => {
			const message = data.toString();
			if (!message.includes('frame=') && !message.includes('time=')) {
			}
		});

		ffmpeg.on('close', () => {
			this.hlsSessions.delete(key);
			// Keep segments on disk; do not remove dir
		});

		const session: HlsSession = {
			key,
			filePath,
			dir,
			manifestPath,
			ffmpeg,
			lastAccess: Date.now(),
		};

		this.hlsSessions.set(key, session);
		return session;
	}

	private async restartHlsPipeline(session: HlsSession): Promise<HlsSession> {
		try {
			session.ffmpeg?.kill('SIGKILL');
		} catch {
			// ignore
		}

		try {
			await fs.promises.rm(session.dir, { recursive: true, force: true });
		} catch {
			// ignore cleanup errors
		}
		await fs.promises.mkdir(session.dir, { recursive: true });
		const manifestPath = path.join(session.dir, 'index.m3u8');
		const refreshed = this.startHlsPipeline(session.key, session.filePath, session.dir, manifestPath);
		return refreshed;
	}

	private async ensureHlsSession(key: string, filePath: string): Promise<HlsSession> {
		const existing = this.hlsSessions.get(key);
		if (existing) {
			existing.lastAccess = Date.now();
			return existing;
		}

		const movieDir = path.dirname(filePath);
		const root = path.join(movieDir, 'hls');
		const dir = path.join(root, key);
		await fs.promises.mkdir(dir, { recursive: true });
		const manifestPath = path.join(dir, 'index.m3u8');
		const firstSegmentPath = path.join(dir, 'segment_00000.ts');

		const manifestExists = await fs.promises
			.access(manifestPath, fs.constants.R_OK)
			.then(() => true)
			.catch(() => false);
		const firstSegmentExists = await fs.promises
			.access(firstSegmentPath, fs.constants.R_OK)
			.then(() => true)
			.catch(() => false);

		if (manifestExists && firstSegmentExists) {
			// Reuse the on-disk HLS output without re-encoding when available.
			this.logger.debug(`Reusing existing HLS artifacts key=${key}`);
			const session: HlsSession = {
				key,
				filePath,
				dir,
				manifestPath,
				ffmpeg: null,
				lastAccess: Date.now(),
			};
			this.hlsSessions.set(key, session);
			return session;
		}

		return this.startHlsPipeline(key, filePath, dir, manifestPath);
	}

	private async cleanupStaleHlsSessions() {
		const now = Date.now();
		for (const [key, session] of this.hlsSessions.entries()) {
			if (now - session.lastAccess < HLS_SESSION_TTL_MS) continue;
			this.logger.debug(`Cleaning stale HLS session key=${key}`);
			try {
				session.ffmpeg?.kill('SIGKILL');
			} catch {
				// ignore
			}
			this.hlsSessions.delete(key);
			// Keep segments on disk; they follow torrent retention
		}
	}

	private async waitForFile(target: string, timeoutMs = 20_000) {
		const start = Date.now();
		while (Date.now() - start < timeoutMs) {
			try {
				await fs.promises.access(target, fs.constants.R_OK);
				return;
			} catch {
				await new Promise((r) => setTimeout(r, 150));
			}
		}
		throw new Error(`File not ready within ${timeoutMs}ms: ${target}`);
	}

	private async calculateSeekPosition(filePath: string, startByte: number): Promise<number> {
		return new Promise((resolve, reject) => {
			// Utiliser ffprobe pour obtenir la durée et la taille
			const ffprobe = spawn('ffprobe', [
				'-v', 'error',
				'-show_entries', 'format=duration,size',
				'-of', 'json',
				filePath
			]);

			let output = '';
			ffprobe.stdout.on('data', (data) => {
				output += data.toString();
			});

			ffprobe.on('close', (code) => {
				if (code !== 0) {
					return reject(new Error(`ffprobe exited with code ${code}`));
				}

				try {
					const data = JSON.parse(output);
					const duration = parseFloat(data.format?.duration || 0);
					const fileSize = parseInt(data.format?.size || 0, 10);

					if (duration > 0 && fileSize > 0) {
						// Calculer la position: (startByte / fileSize) * duration
						const seekSeconds = (startByte / fileSize) * duration;
						resolve(seekSeconds);
					} else {
						reject(new Error('Invalid duration or file size'));
					}
				} catch (err) {
					reject(err);
				}
			});

			ffprobe.on('error', (err) => {
				reject(err);
			});
		});
	}


	// This way we can check path later for the sake of updating the time to delete
	private async rememberStoragePath(movie: Movie, filePath: string) {
		if (!movie?.id || !isUUID(movie.id)) {
			return;
		}
		const existing = movie.storagePath;
		if (existing === filePath) {
			return;
		}
		await this.movieRepository.update({ id: movie.id }, { storagePath: filePath });
	}


	// Called by the movie service for error handling
	// streaming is convenient beacuse of its pairing with both torrent and movie service
	async probeReady(movie: Movie, torrentHash: string): Promise<{ ready: boolean }> {
		if (!torrentHash) {
			return { ready: false };
		}
		const probe = await this.torrentService.probePlayableFile(torrentHash);
		if (probe.ready) {
			try {
				const readyPath = await this.torrentService.waitForPlayableFile(torrentHash, 1);
				if (readyPath) {
					await this.rememberStoragePath(movie, readyPath);
				}
			} catch {
			}
		}
		return { ready: Boolean(probe.ready) };
	}

	async getDurationSeconds(torrentHash: string): Promise<number | null> {
		if (!torrentHash) return null;
		const cached = this.durationCache.get(torrentHash);
		if (typeof cached === 'number') {
			return cached;
		}

		let filePath: string | null = null;
		try {
			filePath = await this.torrentService.waitForPlayableFile(torrentHash, 2);
		} catch {
			this.logger.debug(`getDurationSeconds: waitForPlayableFile timeout hash=${torrentHash}`);
			return null;
		}
		if (!filePath) return null;

		this.logger.debug(`getDurationSeconds: probing duration hash=${torrentHash} path=${filePath}`);

		try {
			const duration = await this.probeDuration(filePath);
			if (typeof duration === 'number' && Number.isFinite(duration) && duration > 0) {
				this.durationCache.set(torrentHash, duration);
				this.logger.debug(`getDurationSeconds: durationSeconds=${duration.toFixed(3)} hash=${torrentHash}`);
				return duration;
			}
			this.logger.warn(`getDurationSeconds: invalid duration hash=${torrentHash} duration=${duration}`);
		} catch (err: any) {
			this.logger.warn(`getDurationSeconds: ffprobe failed hash=${torrentHash} err=${err?.message || err}`);
			return null;
		}

		return null;
	}

	async cleanupHlsSession(movieId: string, torrentHash: string) {
		const key = `${movieId}-${torrentHash}`;
		const session = this.hlsSessions.get(key);
		if (!session) return;
		try {
			session.ffmpeg?.kill('SIGKILL');
		} catch {
			// ignore
		}
		this.hlsSessions.delete(key);
		// Keep on-disk artifacts; they may be reused.
	}

	private async probeDuration(filePath: string): Promise<number | null> {
		return new Promise((resolve, reject) => {
			const ffprobe = spawn('ffprobe', [
				'-v', 'error',
				'-show_entries', 'format=duration',
				'-of', 'default=noprint_wrappers=1:nokey=1',
				filePath,
			]);

			let output = '';
			ffprobe.stdout.on('data', (data) => {
				output += data.toString();
			});

			ffprobe.on('close', (code) => {
				if (code !== 0) {
					return reject(new Error(`ffprobe exited with code ${code}`));
				}
				const parsed = parseFloat(output.trim());
				if (!Number.isFinite(parsed) || parsed <= 0) {
					return reject(new Error('Invalid duration'));
				}
				this.logger.debug(`probeDuration: parsed=${parsed.toFixed(3)}s path=${filePath}`);
				resolve(parsed);
			});

			ffprobe.on('error', (err) => {
				this.logger.warn(`probeDuration: ffprobe error path=${filePath} err=${err?.message || err}`);
				reject(err);
			});
		});
	}
}
