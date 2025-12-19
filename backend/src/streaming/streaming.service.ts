import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Request, Response } from 'express';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { isUUID } from 'class-validator';
import { Movie } from '../movies/entities/movie.entity';
import { TorrentService } from '../torrent/torrent.service';
import { SubtitlesService } from '../subtitles/subtitles.service';
import { StreamingMetricsService } from './streaming-metrics.service';
import * as fs from 'fs';
import * as path from 'path';
import { spawn, ChildProcess } from 'child_process';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';

@Injectable()
export class StreamingService implements OnModuleDestroy {
	private readonly logger = new Logger(StreamingService.name);
	private readonly MAX_CONCURRENT_FFMPEG = 5;
	private readonly activeFfmpegProcesses = new Set<ChildProcess>();
	private readonly moviesPath: string;

	constructor(
		private readonly torrentService: TorrentService,
		private readonly subs: SubtitlesService,
		private readonly configService: ConfigService,
		private readonly metrics: StreamingMetricsService,
		@InjectRepository(Movie)
		private readonly movieRepository: Repository<Movie>,
	) {
		this.moviesPath = this.configService.get<string>('MOVIES_PATH', '/var/movies');
	}

	onModuleDestroy() {
		// Kill all active FFmpeg processes on shutdown
		for (const proc of this.activeFfmpegProcesses) {
			try {
				proc.kill('SIGTERM');
			} catch {
				// ignore
			}
		}
		this.activeFfmpegProcesses.clear();
	}


	// Let Movie and Torrent Service handle source selection and
	// allow Stream service to focus on streaming from a given source
	async stream(
		movie: Movie,
		req: Request,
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
			this.logger.debug(
				`No active torrent for movie=${movie.id}`,
			);
			if (!res.headersSent) {
				res.status(404).json({ error: 'No active torrent' });
			}
			return;
		}

		// Attendre qu'un fichier soit disponible pour le streaming.
		const filePath = await this.torrentService.waitForPlayableFile(torrentHash, 20);
		if (!filePath) {
			if (!res.headersSent) {
				res.status(503).json({ error: 'File not ready yet, please retry' });
			}
			return;
		}

		// Update movie storagePath so we can delete it 30 days after last watched
		await this.rememberStoragePath(movie, filePath).catch((err: any) => {
			this.logger.debug(
				`Failed to remember storagePath for movie=${movie.id}: ${err?.message || String(err)}`,
			);
		});

		this.logger.log(`Streaming from file movie=${movie.id} path=${filePath}`);

		// HEAD requests for FFmpeg transcoding: return basic headers without starting process
		const compatible = await this.isDirectStreamCompatible(filePath);
		if (!compatible && req.method === 'HEAD') {
			// For FFmpeg transcode + HEAD: just return headers, don't start process
			this.logger.debug(`HEAD request for FFmpeg stream, returning 200 without starting process`);
			res.writeHead(200, {
				'Content-Type': 'video/mp4',
				'Cache-Control': 'no-cache',
			});
			res.end();
			return;
		}

		// Decide streaming strategy based on actual codecs, not just file extension
		if (compatible) {
			this.logger.log(`Direct streaming (browser-compatible codecs): ${filePath}`);
			return this.streamDirect(filePath, res, range, torrentHash);
		} else {
			this.logger.log(`FFmpeg conversion required for ${path.extname(filePath)} (incompatible codecs)`);
			return this.streamWithFfmpeg(filePath, res, range);
		}
	}

	private sanitizeFilePath(filePath: string): string {
		// Normalize and resolve path to prevent traversal attacks
		const normalized = path.normalize(filePath);
		const resolved = path.resolve(normalized);
		const moviesPath = path.resolve(this.moviesPath);

		// Ensure file is within movies directory
		if (!resolved.startsWith(moviesPath)) {
			throw new Error('Invalid file path - outside movies directory');
		}

		// Check for suspicious characters that could be used for injection
		const basename = path.basename(resolved);
		if (basename.includes('..') || basename.includes(';') || basename.includes('|') || basename.includes('`') || basename.includes('$')) {
			throw new Error('Invalid file name - contains suspicious characters');
		}

		return resolved;
	}

	private async isDirectStreamCompatible(filePath: string): Promise<boolean> {
		// Verify actual codecs are browser-compatible (works for any container format)
		try {
			const codecs = await this.probeCodecs(filePath);
			return this.areCodecsBrowserCompatible(codecs);
		} catch (err: any) {
			this.logger.warn(`Failed to probe codecs for ${filePath}: ${err.message}, assuming incompatible`);
			return false;
		}
	}

	private async streamDirect(filePath: string, res: Response, range?: string, torrentHash?: string) {
		try {
			// Sanitize file path to prevent injection
			const safePath = this.sanitizeFilePath(filePath);

			const stat = await fs.promises.stat(safePath);
			const fileSize = stat.size;
			const contentType = this.getContentType(safePath);

			// Get actual available bytes from torrent (for progressive download)
			let availableBytes = fileSize;
			if (torrentHash) {
				// Wait for initial bytes to be available (retry with exponential backoff)
				const minBytes = Math.min(1024 * 1024, fileSize * 0.02); // 1MB or 2% of file
				availableBytes = await this.waitForInitialBytes(torrentHash, safePath, fileSize, minBytes, 30_000);

				if (availableBytes === 0) {
					this.logger.warn(`Torrent ${torrentHash} has no bytes available after 30s`);
					res.status(503).json({ error: 'Torrent not ready yet, please retry in a few seconds' });
					return;
				}

				this.logger.debug(`Torrent progress: ${availableBytes}/${fileSize} bytes (${((availableBytes / fileSize) * 100).toFixed(1)}%)`);
			}

			if (range) {
				// Parse Range header: "bytes=start-end"
				const parts = range.replace(/bytes=/, '').split('-');
				const start = parseInt(parts[0], 10);
				const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;

				// Validate range values
				if (isNaN(start) || isNaN(end)) {
					this.logger.warn(`Invalid Range header: ${range}`);
					res.status(416).json({ error: 'Invalid Range header' });
					return;
				}

				if (start < 0 || end < 0 || start >= fileSize || end >= fileSize) {
					this.logger.warn(`Range out of bounds: ${start}-${end} for file size ${fileSize}`);
					res.status(416)
						.setHeader('Content-Range', `bytes */${fileSize}`)
						.json({ error: 'Range Not Satisfiable' });
					return;
				}

				if (start > end) {
					this.logger.warn(`Invalid range order: ${start} > ${end}`);
					res.status(416).json({ error: 'Invalid range order' });
					return;
				}

				// Limit range to available bytes (for torrents in progress)
				const effectiveEnd = Math.min(end, availableBytes - 1);
				if (start > effectiveEnd) {
					this.logger.warn(`Requested range ${start}-${end} beyond available bytes ${availableBytes}`);
					res.status(416)
						.setHeader('Content-Range', `bytes */${fileSize}`)
						.setHeader('X-Available-Bytes', String(availableBytes))
						.json({ error: 'Range not yet downloaded' });
					return;
				}

				const chunkSize = effectiveEnd - start + 1;

				this.logger.debug(
					`Range request: ${start}-${effectiveEnd}/${fileSize} (${chunkSize} bytes, available: ${availableBytes}) for ${safePath}`,
				);

				res.writeHead(206, {
					'Content-Range': `bytes ${start}-${effectiveEnd}/${fileSize}`,
					'Accept-Ranges': 'bytes',
					'Content-Length': chunkSize,
					'Content-Type': contentType,
					'Cache-Control': 'no-cache',
					'X-Available-Bytes': String(availableBytes),
				});

				const stream = fs.createReadStream(safePath, { start, end: effectiveEnd });
				stream.pipe(res);

				stream.on('error', (err) => {
					this.logger.error(`Stream error for ${safePath}: ${err.message}`);
					stream.destroy();
					if (!res.headersSent) {
						res.status(500).end();
					}
				});

				// Clean up stream if client disconnects
				res.on('close', () => {
					stream.destroy();
				});
			} else {
				// Full file streaming
				this.logger.debug(`Full file streaming: ${fileSize} bytes for ${safePath}`);

				res.writeHead(200, {
					'Content-Length': fileSize,
					'Content-Type': contentType,
					'Accept-Ranges': 'bytes',
					'Cache-Control': 'no-cache',
					'X-Available-Bytes': String(availableBytes),
				});

				const stream = fs.createReadStream(safePath);
				stream.pipe(res);

				stream.on('error', (err) => {
					this.logger.error(`Stream error for ${safePath}: ${err.message}`);
					stream.destroy();
					if (!res.headersSent) {
						res.status(500).end();
					}
				});

				// Clean up stream if client disconnects
				res.on('close', () => {
					stream.destroy();
				});
			}
		} catch (err: any) {
			this.logger.error(`Failed to stream ${filePath}: ${err?.message || err}`);
			if (!res.headersSent) {
				res.status(500).json({ error: 'Streaming failed' });
			}
		}
	}

	private async streamWithFfmpeg(filePath: string, res: Response, range?: string) {
		// Check concurrent limit
		if (this.activeFfmpegProcesses.size >= this.MAX_CONCURRENT_FFMPEG) {
			this.logger.warn(
				`FFmpeg concurrent limit reached (${this.activeFfmpegProcesses.size}/${this.MAX_CONCURRENT_FFMPEG})`,
			);
			res.status(503).json({ error: 'Server busy, too many active conversions. Please retry later.' });
			return;
		}

		// Sanitize file path
		try {
			filePath = this.sanitizeFilePath(filePath);
		} catch (err: any) {
			this.logger.error(`Path sanitization failed: ${err.message}`);
			res.status(400).json({ error: 'Invalid file path' });
			return;
		}

		// Validate file with ffprobe before launching expensive transcoding
		try {
			await this.validateVideoFile(filePath);
		} catch (err: any) {
			this.logger.error(`File validation failed for ${filePath}: ${err.message}`);
			res.status(400).json({ error: 'Invalid or corrupted video file' });
			return;
		}

		this.logger.log(`Starting FFmpeg conversion: ${filePath}`);

		const ext = path.extname(filePath).toLowerCase();
		const sessionId = randomUUID();

		// Start metrics tracking
		this.metrics.startTranscode(sessionId, ext, 'unknown'); // movieId would need to be passed

		const args = ['-i', filePath];

		// Support des Range requests avec calcul précis via ffprobe
		if (range) {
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
			'-preset', 'veryfast',
			'-crf', '23',
			'-c:a', 'aac',
			'-b:a', '128k',
			// Flags pour le streaming progressif MP4
			'-movflags', 'frag_keyframe+empty_moov+default_base_moof',
			'-f', 'mp4',
			'pipe:1' // Sortie vers stdout
		);

		const ffmpeg = spawn('ffmpeg', args);
		let cleanedUp = false;
		let killTimeout: NodeJS.Timeout | null = null;

		// Track this process
		this.activeFfmpegProcesses.add(ffmpeg);

		res.writeHead(200, {
			'Content-Type': 'video/mp4',
			// Note: Accept-Ranges intentionally omitted for FFmpeg transcoding
			// because we cannot handle byte-range requests on the fly.
			// This disables seeking until transcoding is complete.
			'Transfer-Encoding': 'chunked',
			'Cache-Control': 'no-cache',
		});

		ffmpeg.stdout.pipe(res);

		ffmpeg.stderr.on('data', (data) => {
			const message = data.toString();
			// Filter verbose progress messages
			if (!message.includes('frame=') && !message.includes('time=')) {
				this.logger.debug(`FFmpeg: ${message.trim()}`);
			}
		});

		ffmpeg.on('error', (error) => {
			this.logger.error(`FFmpeg process error: ${error.message}`);
			this.activeFfmpegProcesses.delete(ffmpeg);
			this.metrics.recordError(sessionId, `process_error: ${error.message}`);
			if (!res.headersSent) {
				res.status(500).json({ error: 'Conversion failed' });
			}
		});

		ffmpeg.on('close', (code) => {
			this.activeFfmpegProcesses.delete(ffmpeg);
			if (killTimeout) {
				clearTimeout(killTimeout);
				killTimeout = null;
			}
			if (cleanedUp) {
				this.logger.debug(`FFmpeg terminated after cleanup (code=${code})`);
				return;
			}
			if (code !== 0 && code !== null) {
				this.logger.error(`FFmpeg exited with code ${code} for ${filePath}`);
				this.metrics.recordError(sessionId, `exit_code_${code}`);
			} else {
				this.logger.log(`FFmpeg conversion completed for ${filePath}`);
				this.metrics.endTranscode(sessionId);
			}
		});

		// Graceful cleanup on client disconnect
		res.on('close', () => {
			if (cleanedUp) return;
			cleanedUp = true;
			this.logger.debug('Client disconnected, stopping FFmpeg');

			// Try SIGTERM first for graceful shutdown
			ffmpeg.kill('SIGTERM');

			// Force kill after 2 seconds if still running
			killTimeout = setTimeout(() => {
				if (ffmpeg.exitCode === null) {
					this.logger.debug('FFmpeg did not stop gracefully, sending SIGKILL');
					ffmpeg.kill('SIGKILL');
				}
				killTimeout = null;
			}, 2000);
		});
	}

	private getContentType(filePath: string) {
		const ext = path.extname(filePath).toLowerCase();
		const types: Record<string, string> = {
			'.mp4': 'video/mp4',
			'.mkv': 'video/x-matroska',
			'.avi': 'video/x-msvideo',
			'.mov': 'video/quicktime',
			'.webm': 'video/webm',
			'.flv': 'video/x-flv',
			'.wmv': 'video/x-ms-wmv',
			'.m4v': 'video/x-m4v',
			'.mpg': 'video/mpeg',
			'.mpeg': 'video/mpeg',
			'.3gp': 'video/3gpp',
		};
		return types[ext] || 'application/octet-stream';
	}

	private async probeCodecs(filePath: string): Promise<{ video?: string; audio?: string }> {
		return new Promise((resolve, reject) => {
			const ffprobe = spawn('ffprobe', [
				'-v', 'error',
				'-show_entries', 'stream=codec_name,codec_type',
				'-of', 'json',
				filePath
			]);

			let output = '';
			let timedOut = false;

			const timeout = setTimeout(() => {
				timedOut = true;
				ffprobe.kill('SIGKILL');
				reject(new Error('ffprobe codec probe timeout'));
			}, 5_000);

			ffprobe.stdout.on('data', (data) => {
				output += data.toString();
			});

			ffprobe.on('close', (code) => {
				clearTimeout(timeout);
				if (timedOut) return;

				if (code !== 0) {
					return reject(new Error(`ffprobe exited with code ${code}`));
				}

				try {
					const data = JSON.parse(output);
					const streams = data.streams || [];
					const result: { video?: string; audio?: string } = {};

					// Find first video and audio codec
					for (const stream of streams) {
						if (stream.codec_type === 'video' && stream.codec_name && !result.video) {
							result.video = stream.codec_name;
						}
						if (stream.codec_type === 'audio' && stream.codec_name && !result.audio) {
							result.audio = stream.codec_name;
						}
					}

					resolve(result);
				} catch (err) {
					reject(new Error('Failed to parse ffprobe codec output'));
				}
			});

			ffprobe.on('error', (err) => {
				clearTimeout(timeout);
				if (!timedOut) reject(err);
			});
		});
	}

	private areCodecsBrowserCompatible(codecs: { video?: string; audio?: string }): boolean {
		// Browser-compatible video codecs
		const compatibleVideo = [
			'h264',      // H.264/AVC - widely supported
			'vp8',       // VP8 - WebM
			'vp9',       // VP9 - WebM
			'av1',       // AV1 - modern browsers
		];

		// Browser-compatible audio codecs
		const compatibleAudio = [
			'aac',       // AAC - widely supported
			'mp3',       // MP3
			'opus',      // Opus - WebM
			'vorbis',    // Vorbis - WebM
		];

		// Check video codec
		if (codecs.video && !compatibleVideo.includes(codecs.video.toLowerCase())) {
			this.logger.debug(`Incompatible video codec: ${codecs.video}`);
			return false;
		}

		// Check audio codec (optional, some videos have no audio)
		if (codecs.audio && !compatibleAudio.includes(codecs.audio.toLowerCase())) {
			this.logger.debug(`Incompatible audio codec: ${codecs.audio}`);
			return false;
		}

		this.logger.debug(`Compatible codecs detected: video=${codecs.video || 'none'} audio=${codecs.audio || 'none'}`);
		return true;
	}

	private async validateVideoFile(filePath: string): Promise<void> {
		return new Promise((resolve, reject) => {
			const ffprobe = spawn('ffprobe', [
				'-v', 'error',
				'-select_streams', 'v:0',
				'-show_entries', 'stream=codec_type',
				'-of', 'json',
				filePath
			]);

			let output = '';
			let timedOut = false;

			const timeout = setTimeout(() => {
				timedOut = true;
				ffprobe.kill('SIGKILL');
				reject(new Error('ffprobe validation timeout'));
			}, 5_000);

			ffprobe.stdout.on('data', (data) => {
				output += data.toString();
			});

			ffprobe.on('close', (code) => {
				clearTimeout(timeout);
				if (timedOut) return;

				if (code !== 0) {
					return reject(new Error(`Invalid or corrupted video file (exit code ${code})`));
				}

				try {
					const data = JSON.parse(output);
					if (!data.streams || data.streams.length === 0) {
						return reject(new Error('No video stream found'));
					}
					resolve();
				} catch (err) {
					reject(new Error('Failed to parse ffprobe output'));
				}
			});

			ffprobe.on('error', (err) => {
				clearTimeout(timeout);
				if (!timedOut) reject(err);
			});
		});
	}

	private async calculateSeekPosition(filePath: string, startByte: number): Promise<number> {
		return new Promise((resolve, reject) => {
			const ffprobe = spawn('ffprobe', [
				'-v', 'error',
				'-show_entries', 'format=duration,size',
				'-of', 'json',
				filePath
			]);

			let output = '';
			let timedOut = false;

			// Timeout after 10 seconds
			const timeout = setTimeout(() => {
				timedOut = true;
				ffprobe.kill('SIGKILL');
				reject(new Error('ffprobe timeout after 10 seconds'));
			}, 10_000);

			ffprobe.stdout.on('data', (data) => {
				output += data.toString();
			});

			ffprobe.on('close', (code) => {
				clearTimeout(timeout);
				if (timedOut) return;

				if (code !== 0) {
					return reject(new Error(`ffprobe exited with code ${code}`));
				}

				try {
					const data = JSON.parse(output);
					const duration = parseFloat(data.format?.duration || 0);
					const fileSize = parseInt(data.format?.size || 0, 10);

					if (duration > 0 && fileSize > 0) {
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
				clearTimeout(timeout);
				if (!timedOut) reject(err);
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

	private async waitForInitialBytes(
		torrentHash: string,
		filePath: string,
		fileSize: number,
		minBytes: number,
		maxWaitMs: number
	): Promise<number> {
		const startTime = Date.now();
		let delay = 1000; // Start with 1000ms

		while (Date.now() - startTime < maxWaitMs) {
			const availableBytes = await this.torrentService.getAvailableBytes(torrentHash, filePath);

			// File fully downloaded or has minimum bytes
			if (availableBytes >= fileSize || availableBytes >= minBytes) {
				return availableBytes;
			}

			// Log progress every few attempts
			if (delay >= 2000) {
				this.logger.debug(
					`Waiting for torrent bytes: ${availableBytes}/${fileSize} (need ${minBytes} minimum)`
				);
			}

			// Wait with exponential backoff
			await new Promise(resolve => setTimeout(resolve, delay));
			delay = Math.min(delay * 1.5, 5000); // Max 5s between attempts
		}

		// Final check after timeout
		return await this.torrentService.getAvailableBytes(torrentHash, filePath);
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
}
