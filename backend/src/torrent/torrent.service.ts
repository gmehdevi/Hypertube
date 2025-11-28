import { Injectable, Logger } from '@nestjs/common';
import axios, { AxiosInstance, AxiosResponse } from 'axios';
import { ConfigService } from '@nestjs/config';
import * as path from 'path';
import * as fs from 'fs';

@Injectable()
export class TorrentService {
  private readonly logger = new Logger(TorrentService.name);
  private readonly api: AxiosInstance;
  private readonly moviesPath: string;

  private cookies: string[] = [];
  private sid: string | null = null;

  constructor(private readonly configService: ConfigService) {
    const host = this.configService.get<string>('QBITTORRENT_HOST', 'localhost');
    const port = this.configService.get<number>('QBITTORRENT_PORT', 8080);

    this.moviesPath = this.configService.get<string>('MOVIES_PATH', '/var/movies');

    this.api = axios.create({
      baseURL: `http://${host}:${port}/api/v2`,
      timeout: 10_000,
    });
  }


  private captureCookies(res: AxiosResponse) {
    const setCookie = (res.headers['set-cookie'] || []) as string[];
    if (!setCookie.length) return;

    this.cookies = setCookie;

    const sidCookie = setCookie.find((c) => c.startsWith('SID='));
    if (sidCookie) {
      this.sid = sidCookie.split(';')[0]; // "SID=....."
      this.logger.debug(`Captured qBittorrent SID cookie: ${this.sid}`);
    } else {
      this.logger.warn(`qBittorrent login returned no SID cookie: ${JSON.stringify(setCookie)}`);
    }
  }

  private get authHeaders() {
    return this.sid ? { Cookie: this.sid } : {};
  }



  private async ensureSession() {
    if (this.cookies.length > 0) return;

    const username = this.configService.get<string>('QBITTORRENT_USERNAME', 'admin');
    const password = this.configService.get<string>('QBITTORRENT_PASSWORD', 'adminadmin');
    const body = new URLSearchParams({ username, password }).toString();

    try {
      const res = await this.api.post('/auth/login', body, {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        validateStatus: () => true,
      });

      if (res.status !== 200) {
        this.logger.error(
          `qBittorrent login failed: status=${res.status} body=${JSON.stringify(res.data)}`,
        );
        throw new Error(`qBittorrent login failed (${res.status})`);
      }

      const setCookie = res.headers['set-cookie'] || [];
      if (!setCookie.length) {
        this.logger.error('qBittorrent login succeeded but no SID cookie was captured');
        throw new Error('qBittorrent login succeeded but no SID cookie was captured');
      }

      this.cookies = setCookie;
      this.api.defaults.headers.Cookie = this.cookies.join('; ');

      this.logger.log('Authenticated to qBittorrent Web API');
    } catch (err: any) {
      this.logger.error(`qBittorrent login error: ${err?.message || String(err)}`);
      throw err;
    }
  }


  async ping(): Promise<string | null> {
    try {
      // Make sure we are logged in and have a SID cookie
      await this.ensureSession();

      const res = await this.api.get('/app/version', {
        validateStatus: () => true, // don't throw on non-2xx
      });

      if (res.status === 200) {
        this.logger.debug(`Torrent ping OK: version=${res.data}`);
        return String(res.data);
      }

      this.logger.debug(
        `Torrent ping non-200 after login: status=${res.status} body=${JSON.stringify(
          res.data,
        )}`,
      );

      return `HTTP ${res.status}`;
    } catch (err) {
      this.logger.error(
        `Torrent client ping failed (network or login error): ${
          (err as any)?.message || String(err)
        }`,
      );
      return null;
    }
  }


  async addTorrent(magnet: string, savePath?: string): Promise<string | null> {
    await this.ensureSession();
    this.logger.log(`Adding torrent: ${magnet}`);

    const payload = new URLSearchParams({
      urls: magnet,
      savepath: savePath || this.moviesPath,
      sequentialDownload: 'true',
      firstLastPiecePriority: 'true',
    });

    await this.api.post('/torrents/add', payload.toString(), {
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        ...this.authHeaders,
      },
    });

    const torrent = await this.findTorrentByMagnet(magnet);
    if (torrent?.hash) {
      await this.enableSequentialDownload(torrent.hash);
      return torrent.hash;
    }
    return null;
  }

  async getTorrentFilePath(hash: string): Promise<string | null> {
    await this.ensureSession();
    const files = await this.getFiles(hash);
    if (!files || files.length === 0) return null;

    const videoFiles = files.filter((f: any) =>
      /\.(mp4|mkv|avi|mov|webm)$/i.test(f.name),
    );
    const target = (videoFiles.length > 0 ? videoFiles : files).sort(
      (a: any, b: any) => b.size - a.size,
    )[0];

    const fullPath = path.join(this.moviesPath, target.name);
    return fullPath;
  }

  async enableSequentialDownload(hash: string) {
    await this.ensureSession();
    await this.api.post(
      '/torrents/setSequentialDownload',
      new URLSearchParams({ hashes: hash, value: 'true' }).toString(),
      {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          ...this.authHeaders,
        },
      },
    );
    return true;
  }

  private async findTorrentByMagnet(magnet: string): Promise<any | null> {
    await this.ensureSession();
    const res = await this.api.get('/torrents/info', {
      params: { filter: 'all' },
      headers: this.authHeaders,
    });
    return (
      res.data?.find(
        (t: any) => t.magnetUri === magnet || t.magnet_uri === magnet,
      ) || null
    );
  }

  private async getFiles(hash: string): Promise<any[]> {
    await this.ensureSession();
    const res = await this.api.get('/torrents/files', {
      params: { hash },
      headers: this.authHeaders,
    });
    return res.data || [];
  }

  async getFilesByHash(hash: string): Promise<any[]> {
    return this.getFiles(hash);
  }

  async waitForPlayableFile(
    hash: string,
    minSizeBytes = 5 * 1024 * 1024,
    attempts = 15,
  ): Promise<string | null> {
    for (let i = 0; i < attempts; i++) {
      const filePath = await this.getTorrentFilePath(hash);
      if (filePath && (await this.existsAndLargeEnough(filePath, minSizeBytes))) {
        return filePath;
      }
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
    return null;
  }

  private async existsAndLargeEnough(fullPath: string, minSizeBytes: number) {
    try {
      const stat = await fs.promises.stat(fullPath);
      return stat.size >= minSizeBytes;
    } catch {
      return false;
    }
  }
}
