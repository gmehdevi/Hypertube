import { Injectable } from '@nestjs/common';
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
  private readonly hlsSessions = new Map<string, HlsSession>();

  constructor(
    private readonly torrentService: TorrentService,
    private readonly subs: SubtitlesService,
    @InjectRepository(Movie)
    private readonly movieRepository: Repository<Movie>,
  ) {}

  private cleanupTimer = setInterval(() => {
    this.cleanupStaleHlsSessions().catch(() => {});
  }, 60_000);
  teardownHlsSession(movieId: string, torrentHash: string) {
    const key = `${movieId}-${torrentHash}`;
    const session = this.hlsSessions.get(key);
    if (!session) return;
    try {
      session.ffmpeg.kill('SIGKILL');
    } catch {
    }
    this.hlsSessions.delete(key);
    fs.promises.rm(session.dir, { recursive: true, force: true }).catch(() => {});
  }

  // Direct HTTP streaming with Range support, used by /movies/:id/stream.
  // Frontend currently uses HLS, but this remains available for completeness.
  async stream(
    movie: Movie,
    res: Response,
    range?: string,
    preferredLang?: string,
    torrentHash?: string,
    startAtSeconds?: number, // playback hint from UserMovieStatus
  ) {
    try {
      if (!torrentHash) {
        if (!res.headersSent) {
          res.status(204).end();
        }
        return;
      }

      const filePath = await this.torrentService.waitForPlayableFile(torrentHash, 20);
      if (!filePath) {
        if (!res.headersSent) {
          res.status(204).end();
        }
        return;
      }

      await this.rememberStoragePath(movie, filePath).catch((err: any) => {
        return err;
      });

      const ext = path.extname(filePath).toLowerCase();
      if (ext === '.mp4' || ext === '.m4v') {
        return this.streamFromFfmpeg(filePath, res, range, startAtSeconds);
      }

      if (this.needsConversion(filePath)) {
        return this.streamFromFfmpeg(filePath, res, range, startAtSeconds);
      }

      return this.streamFromFile(filePath, res, range);
    } catch (err: any) {
      if (!res.headersSent) {
        res.status(204).end();
      }
    }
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
      return res.status(204).end();
    }

    try {
      const filePath = await this.torrentService.waitForPlayableFile(torrentHash, 20);
      if (!filePath) {
        if (!res.headersSent) {
          return res.status(204).end();
        }
        return;
      }

      const sessionKey = `${movie.id}-${torrentHash}`;
      const session = await this.ensureHlsSession(sessionKey, filePath);
      await this.waitForFile(session.manifestPath, 60_000);

      const firstSegment = path.join(session.dir, 'segment_00000.ts');
      try {
        await this.waitForFile(firstSegment, 60_000);
      } catch {
        // If the first segment is still not ready, continue; segment handler also waits.
      }

      const raw = await fs.promises.readFile(session.manifestPath, 'utf8');
      if (!raw.startsWith('#EXTM3U') || !raw.includes('#EXTINF')) {
        if (!res.headersSent) {
          return res.status(204).end();
        }
        return;
      }

      const ffmpegDone = session.ffmpeg.exitCode !== null;
      const manifestWithEnd =
        ffmpegDone && !raw.includes('#EXT-X-ENDLIST')
          ? raw.trimEnd() + '\n#EXT-X-ENDLIST\n'
          : raw;

      const qs = new URLSearchParams();
      if (authToken) qs.set('token', authToken);
      if (typeof torrentIndex === 'number') qs.set('torrentIndex', String(torrentIndex));
      const querySuffix = qs.toString();
      const manifest = manifestWithEnd.replace(/^(.*segment_\d+\.ts)$/gm, (line) => {
        const filename = line.trim().split('/').pop() || line.trim();
        const prefix = `stream/${filename}`;
        return querySuffix ? `${prefix}?${querySuffix}` : prefix;
      });

      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
      res.setHeader('Cache-Control', 'no-cache');
      res.status(200).send(manifest);

      session.lastAccess = Date.now();
    } catch (err: any) {
      if (!res.headersSent) {
        res.status(204).end();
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
      return res.status(204).end();
    }

    try {
      const filePath = await this.torrentService.waitForPlayableFile(torrentHash, 10);
      if (!filePath) {
        return res.status(204).end();
      }

      const sessionKey = `${movie.id}-${torrentHash}`;
      const session = await this.ensureHlsSession(sessionKey, filePath);
      const segmentPath = path.join(session.dir, segmentName);
      let targetPath = segmentPath;
      try {
        await this.waitForFile(segmentPath, 15_000);
      } catch {
        // If ffmpeg already exited, restart the session to regenerate segments from the current file.
        if (session.ffmpeg.exitCode !== null) {
          const restarted = await this.ensureHlsSession(sessionKey, filePath, true);
          targetPath = path.join(restarted.dir, segmentName);
          await this.waitForFile(targetPath, 20_000);
        } else {
          throw new Error('segment wait timed out');
        }
      }

      const stat = await fs.promises.stat(targetPath);
      if (!stat.isFile() || stat.size <= 0) {
        if (!res.headersSent) {
          return res.status(204).end();
        }
        return;
      }

      res.writeHead(200, {
        'Content-Type': 'video/mp2t',
        'Content-Length': stat.size,
        'Cache-Control': 'no-cache',
      });
      fs.createReadStream(targetPath).pipe(res);
      session.lastAccess = Date.now();
    } catch (err: any) {
      if (!res.headersSent) res.status(204).end();
    }
  }

  private needsConversion(filePath: string): boolean {
    const ext = path.extname(filePath).toLowerCase();
    const unsupportedFormats = [
      '.mkv',
      '.avi',
      '.flv',
      '.wmv',
      '.mpg',
      '.mpeg',
      '.3gp',
      '.rm',
      '.ogv',
    ];
    return unsupportedFormats.includes(ext);
  }

  private streamFromFile(filePath: string, res: Response, range?: string) {
    fs.stat(filePath, (err, stat) => {
      if (err) {
        if (!res.headersSent) {
          res.status(204).end();
        }
        return;
      }

      if (!stat.isFile() || stat.size <= 0) {
        if (!res.headersSent) {
          res.status(204).end();
        }
        return;
      }

      const fileSize = stat.size;
      const contentType = this.getContentType(filePath);

      if (!range) {
        res.writeHead(200, {
          'Content-Type': contentType,
          'Content-Length': fileSize,
          'Accept-Ranges': 'bytes',
        });
        fs.createReadStream(filePath).pipe(res);
        return;
      }

      const parts = range.replace(/bytes=/, '').split('-');
      const start = Number.parseInt(parts[0], 10);
      const end = parts[1] ? Number.parseInt(parts[1], 10) : fileSize - 1;
      const chunkSize = end - start + 1;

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
        if (!res.headersSent) {
          res.status(204).end();
        }
      });

      stream.pipe(res);
    });
  }

  private async streamFromFfmpeg(
    filePath: string,
    res: Response,
    range?: string,
    startAtSeconds?: number,
  ) {
    const args = ['-i', filePath];

    let explicitSeek: number | undefined;
    if (!range && typeof startAtSeconds === 'number' && startAtSeconds > 0) {
      explicitSeek = startAtSeconds;
    }

    if (explicitSeek !== undefined) {
      args.push('-ss', explicitSeek.toString());
    } else if (range) {
      const match = range.match(/bytes=(\d+)-/);
      if (match) {
        const startByte = Number.parseInt(match[1], 10);

        try {
          const seekSeconds = await this.calculateSeekPosition(filePath, startByte);
          if (seekSeconds > 0) {
            args.push('-ss', seekSeconds.toString());
          }
        } catch (err: any) {
          const estimatedSeconds = Math.floor(startByte / (1024 * 1024));
          if (estimatedSeconds > 0) {
            args.push('-ss', estimatedSeconds.toString());
          }
        }
      }
    }

    args.push(
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-crf',
      '23',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-movflags',
      'frag_keyframe+empty_moov+default_base_moof',
      '-f',
      'mp4',
      'pipe:1',
    );

    const ffmpeg = spawn('ffmpeg', args);
    let killedByClient = false;

    res.writeHead(200, {
      'Content-Type': 'video/mp4',
      'Accept-Ranges': 'none',
      'Transfer-Encoding': 'chunked',
    });

    ffmpeg.stdout.pipe(res);

    ffmpeg.stderr.on('data', (data) => {
      const message = data.toString();
      if (!message.includes('frame=') && !message.includes('time=')) {
        return message;
      }
    });

    ffmpeg.on('error', (error) => {
      if (!res.headersSent) {
        res.status(204).end();
      }
    });

    ffmpeg.on('close', (code) => {
      if (killedByClient) {
        return;
      }
      return code;
    });

    res.on('close', () => {
      killedByClient = true;
      ffmpeg.kill('SIGKILL');
    });
  }

  private async ensureHlsSession(key: string, filePath: string, forceRestart = false): Promise<HlsSession> {
    const existing = this.hlsSessions.get(key);
    if (existing && !forceRestart) {
      const dead = existing.ffmpeg.exitCode !== null;
      if (existing.filePath === filePath) {
        existing.lastAccess = Date.now();
        // If ffmpeg already finished, keep serving existing segments.
        return existing;
      }
    }

    if (existing && (forceRestart || existing.filePath !== filePath)) {
      const dead = existing.ffmpeg.exitCode !== null;
      if (!dead) {
        try {
          existing.ffmpeg.kill('SIGKILL');
        } catch {
        }
      }
      this.hlsSessions.delete(key);
      try {
        await fs.promises.rm(existing.dir, { recursive: true, force: true });
      } catch {
      }
    }

    const root = path.join(process.cwd(), 'tmp', 'hls');
    const dir = path.join(root, key);
    await fs.promises.rm(dir, { recursive: true, force: true });
    await fs.promises.mkdir(dir, { recursive: true });
    const manifestPath = path.join(dir, 'index.m3u8');

    const args = [
      '-i',
      filePath,
      '-preset',
      'ultrafast',
      '-c:v',
      'libx264',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-hls_time',
      '4',
      '-hls_list_size',
      '0',
      '-hls_playlist_type',
      'event',
      '-hls_flags',
      'independent_segments',
      '-hls_base_url',
      'stream/',
      '-hls_segment_filename',
      path.join(dir, 'segment_%05d.ts'),
      manifestPath,
    ];

    const ffmpeg = spawn('ffmpeg', args);

    ffmpeg.stderr.on('data', (data) => {
      const message = data.toString();
      if (!message.includes('frame=') && !message.includes('time=')) {
        // keep stderr quiet unless debugging is needed
      }
    });

    ffmpeg.on('close', () => {
      // Keep session data and segments so late requests can still be served.
      const session = this.hlsSessions.get(key);
      if (session) {
        session.lastAccess = Date.now();
      }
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
    return types[ext] || 'video/mp4';
  }

  private async calculateSeekPosition(filePath: string, startByte: number): Promise<number> {
    return new Promise((resolve, reject) => {
      const ffprobe = spawn('ffprobe', [
        '-v',
        'error',
        '-show_entries',
        'format=duration,size',
        '-of',
        'json',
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

        try {
          const data = JSON.parse(output);
          const duration = Number.parseFloat(data.format?.duration || 0);
          const fileSize = Number.parseInt(data.format?.size || 0, 10);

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
        reject(err);
      });
    });
  }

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

  // Lightweight readiness probe used by /movies/:id/stream/check so the
  // frontend can wait until a playable file exists before attaching HLS.
  // Also surfaces a "stalled" flag when qBittorrent reports no progress
  // and no seeds, so the UI can fail fast instead of spinning forever.
  async probeReady(
    movie: Movie,
    torrentHash: string,
  ): Promise<{ ready: boolean; stalled?: boolean }> {
    if (!torrentHash) {
      return { ready: false };
    }
    const [probe, health] = await Promise.all([
      this.torrentService.probePlayableFile(torrentHash),
      this.torrentService.getTorrentHealth(torrentHash),
    ]);

    const stalled =
      !probe.ready &&
      !!health &&
      health.progress < 1 &&
      (health.state.toLowerCase().includes('stalled') ||
        health.seeds <= 0);

    if (probe.ready) {
      try {
        const readyPath = await this.torrentService.waitForPlayableFile(torrentHash, 1);
        if (readyPath) {
          await this.rememberStoragePath(movie, readyPath);
        }
      } catch {
        // ignore update errors
      }
    }
    return { ready: Boolean(probe.ready), stalled: stalled || undefined };
  }
}
