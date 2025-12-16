import { Injectable, Logger, HttpException, HttpStatus } from '@nestjs/common';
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
	ffmpeg: ChildProcessWithoutNullStreams;
	lastAccess: number;
};

const HLS_SESSION_TTL_MS = 2 * 60 * 1000; // 2 minutes of inactivity

@Injectable()
export class StreamingService {
	private readonly logger = new Logger(StreamingService.name);
	private readonly hlsSessions = new Map<string, HlsSession>();

	constructor(
		private readonly torrentService: TorrentService,
		private readonly subs: SubtitlesService,
		@InjectRepository(Movie)
		private readonly movieRepository: Repository<Movie>,
	) { }

	private cleanupTimer = setInterval(() => {
		this.cleanupStaleHlsSessions().catch((err) =>
			this.logger.debug(`cleanupStaleHlsSessions error: ${err?.message || err}`),
		);
	}, 60_000);


	// Let Movie and Torrent Service handle source selection and
	// allow Stream service to focus on streaming from a given source
	async stream(
		movie: Movie,
		res: Response,
		range?: string,
		preferredLang?: string,
		torrentHash?: string,
		startAtSeconds?: number,// playback
	) {
		this.logger.log(
			`Streaming requested movie=${movie.id} title="${movie.title}" ` +
			`torrents=${movie.torrents?.length || 0} range=${range || 'full'} ` +
			`hash=${torrentHash || 'n/a'} resumeAt=${startAtSeconds ?? 0}s`,
		);

		if (!torrentHash) {
			// Since we dont handle torrent anymore we just give up
			this.logger.debug(
				`No active torrent for movie=${movie.id}`,
			);
			if (!res.headersSent) {
				res.status(204).end();
			}
			return;
		}

		// Attendre qu'un fichier soit disponible pour le streaming.
		const filePath = await this.torrentService.waitForPlayableFile(torrentHash, 20);
		if (!filePath) {
			// return 204 to front so it doesnt show error
			if (!res.headersSent) {
				res.status(204).end();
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

		// Everything going through ffmpeg just works better
		const ext = path.extname(filePath).toLowerCase();
		if (ext === '.mp4' || ext === '.m4v') {
			this.logger.log(`Transcoding MP4/M4V for compatibility: ${filePath}`);
			return this.streamFromFfmpeg(filePath, res, range);
		}

		// Vérifier si le format nécessite une conversion
		if (this.needsConversion(filePath)) {
			this.logger.log(`File format requires conversion: ${filePath}`);
			return this.streamFromFfmpeg(filePath, res, range);
		}

		// Streamer directement le fichier avec Range support complet
		return this.streamFromFile(filePath, res, range);
	}

	async streamHlsManifest(
		movie: Movie,
		res: Response,
		preferredLang?: string,
		torrentHash?: string,
		torrentIndex?: number,
		authToken?: string,
	) {
		if (!torrentHash) {
			this.logger.debug(
				`streamHlsManifest: no active torrent for movie=${movie.id}`,
			);
			return res.status(204).end();
		}

		try {
			const filePath = await this.torrentService.waitForPlayableFile(torrentHash, 20);
			if (!filePath) {
				throw new HttpException(
					'Torrent is still starting or has no playable video file yet. Please wait a bit and try again.',
					HttpStatus.SERVICE_UNAVAILABLE,
				);
			}

			const sessionKey = `${movie.id}-${torrentHash}`;
			const session = await this.ensureHlsSession(sessionKey, filePath);
			await this.waitForFile(session.manifestPath, 60_000);
			// Ensure the first segment exists before serving the manifest to reduce initial 404s.
			const firstSegment = path.join(session.dir, 'segment_00000.ts');
			try {
				await this.waitForFile(firstSegment, 60_000);
			} catch {
				// If the first segment is still not ready, continue; segment handler also waits.
			}

			const raw = await fs.promises.readFile(session.manifestPath, 'utf8');
			// If ffmpeg has finished, append EXT-X-ENDLIST so players know the stream is complete.
			const ffmpegDone = session.ffmpeg.exitCode !== null;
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
		preferredLang?: string,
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
			const session = await this.ensureHlsSession(sessionKey, filePath);
			const segmentPath = path.join(session.dir, segmentName);
			await this.waitForFile(segmentPath, 15_000);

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

	private needsConversion(filePath: string): boolean {
		const ext = path.extname(filePath).toLowerCase();
		// Formats non supportés nativement par les navigateurs modernes
		// add mkv
		const unsupportedFormats = ['.mkv', '.avi', '.flv', '.wmv', '.mpg', '.mpeg', '.3gp', '.rm', '.ogv'];
		return unsupportedFormats.includes(ext);
	}

	private streamFromFile(filePath: string, res: Response, range?: string) {
		fs.stat(filePath, (err, stat) => {
			if (err) {
				this.logger.error(`File stat error: ${err.message}`);
				res.status(500).send('Internal server error');
				return;
			}

			const fileSize = stat.size;
			const contentType = this.getContentType(filePath);

			if (!range) {
				// Pas de Range request, envoyer tout le fichier
				this.logger.log(`Streaming full file: ${filePath} (${(fileSize / 1024 / 1024).toFixed(2)}MB)`);
				res.writeHead(200, {
					'Content-Type': contentType,
					'Content-Length': fileSize,
					'Accept-Ranges': 'bytes',
				});
				fs.createReadStream(filePath).pipe(res);
				return;
			}

			// Parse Range header: "bytes=start-end"
			const parts = range.replace(/bytes=/, '').split('-');
			const start = parseInt(parts[0], 10);
			const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
			const chunkSize = end - start + 1;

			this.logger.log(
				`Streaming range: ${range} -> bytes ${start}-${end}/${fileSize} (${(chunkSize / 1024).toFixed(2)}KB)`
			);

			res.writeHead(206, {
				'Content-Range': `bytes ${start}-${end}/${fileSize}`,
				'Accept-Ranges': 'bytes',
				'Content-Length': chunkSize,
				'Content-Type': contentType,
			});

			const stream = fs.createReadStream(filePath, { start, end });

			let bytesStreamed = 0;
			stream.on('data', (chunk) => {
				bytesStreamed += chunk.length;
			});

			stream.on('error', (streamErr) => {
				this.logger.error(`Stream error after ${bytesStreamed} bytes: ${streamErr.message}`);
				if (!res.headersSent) {
					res.status(500).send('Stream error');
				}
			});

			stream.on('end', () => {
				this.logger.log(`Stream completed: ${start}-${end} (sent ${bytesStreamed} bytes)`);
			});

			res.on('close', () => {
				if (bytesStreamed < chunkSize) {
					this.logger.warn(`Client closed connection after receiving ${bytesStreamed}/${chunkSize} bytes`);
				}
			});

			stream.pipe(res);
		});
	}

	private async streamFromFfmpeg(filePath: string, res: Response, range?: string) {
		this.logger.log(`Starting ffmpeg conversion and streaming: ${filePath}`);

		// Arguments ffmpeg pour streaming MP4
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
				res.status(500).send('Conversion error');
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

	private async ensureHlsSession(key: string, filePath: string): Promise<HlsSession> {
		const existing = this.hlsSessions.get(key);
		if (existing) {
			existing.lastAccess = Date.now();
			return existing;
		}

		const root = path.join(process.cwd(), 'tmp', 'hls');
		const dir = path.join(root, key);
		await fs.promises.rm(dir, { recursive: true, force: true });
		await fs.promises.mkdir(dir, { recursive: true });
		const manifestPath = path.join(dir, 'index.m3u8');

		const args = [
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

		this.logger.log(`Starting HLS pipeline key=${key} input=${filePath}`);
		const ffmpeg = spawn('ffmpeg', args);

		ffmpeg.stderr.on('data', (data) => {
			const message = data.toString();
			if (!message.includes('frame=') && !message.includes('time=')) {
			}
		});

		ffmpeg.on('close', (code) => {
			this.hlsSessions.delete(key);
			fs.promises.rm(dir, { recursive: true, force: true }).catch(() => { });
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

	private async cleanupStaleHlsSessions() {
		const now = Date.now();
		for (const [key, session] of this.hlsSessions.entries()) {
			if (now - session.lastAccess < HLS_SESSION_TTL_MS) continue;
			this.logger.debug(`Cleaning stale HLS session key=${key}`);
			try {
				session.ffmpeg.kill('SIGKILL');
			} catch {
				// ignore
			}
			this.hlsSessions.delete(key);
			try {
				await fs.promises.rm(session.dir, { recursive: true, force: true });
			} catch {
				// ignore cleanup errors
			}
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
		return types[ext] || 'video/mp4'; // Fallback à video/mp4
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
}
