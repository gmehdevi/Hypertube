import { Injectable, Logger } from '@nestjs/common';
import axios, { AxiosInstance, AxiosResponse } from 'axios';
import * as FormData from 'form-data';
import { ConfigService } from '@nestjs/config';
import * as path from 'path';
import * as fs from 'fs';

@Injectable()
export class TorrentService {
  private readonly logger = new Logger(TorrentService.name);
  private readonly api: AxiosInstance;
  private readonly moviesPath: string;
  private readonly baseMinSizeBytes = 16 * 1024 * 1024;

  private cookies: string[] = [];

  constructor(private readonly configService: ConfigService) {
    const host = this.configService.get<string>('QBITTORRENT_HOST', 'localhost');
    const port = this.configService.get<number>('QBITTORRENT_PORT', 8080);

    this.moviesPath = this.configService.get<string>('MOVIES_PATH', '/var/movies');

    this.api = axios.create({
      baseURL: `http://${host}:${port}/api/v2`,
      timeout: 10_000,
    });
  }


  private get authHeaders() {
    // qBittorrent WebUI enables CSRF protection by default and returns 403
    // unless requests carry a Referer that matches the WebUI origin. All
    // calls here are server-to-server within the docker network, so we can
    // safely send a stable internal Referer.
    try {
      const base = this.api.defaults.baseURL || '';
      const origin = base.replace(/\/api\/v2\/?$/, '/');
      return origin
        ? {
            Referer: origin,
          }
        : {};
    } catch {
      return {};
    }
  }



  // Used by /v1/movies/:id/stream and /v1/movies/:id/torrent-activity (ensures authenticated session).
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

      // Log qBittorrent's configured save path to help debug path issues.
      try {
        const prefs = await this.api.get('/app/preferences', {
          headers: this.authHeaders,
        });
        const savePath =
          (prefs.data && (prefs.data.save_path || prefs.data['save_path'])) || 'n/a';
        this.logger.log(
          `qBittorrent preferences: save_path=${savePath} moviesPath=${this.moviesPath}`,
        );
      } catch (prefErr: any) {
        this.logger.debug(
          `Failed to read qBittorrent preferences: ${prefErr?.message || String(prefErr)}`,
        );
      }
    } catch (err: any) {
      this.logger.error(`qBittorrent login error: ${err?.message || String(err)}`);
      throw err;
    }
  }


  // Used by /v1/movies/:id/stream (logs qBittorrent version).
  async ping(): Promise<string | null> {
    try {
      await this.ensureSession();

      const res = await this.api.get('/app/version', {
        validateStatus: () => true,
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


  // Used by /v1/movies/:id/stream and /v1/movies/:id/torrent-activity (adds or reuses a torrent).
  async addTorrent(magnetOrUrl: string, savePath?: string): Promise<string | null> {
    await this.ensureSession();
    this.logger.log(
      `addTorrent: requested url=${magnetOrUrl} savePath=${savePath || this.moviesPath}`,
    );

    const isMagnet = magnetOrUrl.startsWith('magnet:');

    let hashFromMagnet: string | null = null;
    if (isMagnet) {
      hashFromMagnet = this.extractHashFromMagnet(magnetOrUrl);
      if (hashFromMagnet) {
        try {
          const existing = await this.getTorrentByHash(hashFromMagnet);
          if (existing) {
            this.logger.debug(
              `addTorrent: reusing existing torrent hash=${hashFromMagnet}`,
            );
            await this.configureTorrentForStreaming(hashFromMagnet);
            return hashFromMagnet;
          }
        } catch (err: any) {
          this.logger.debug(
            `addTorrent: getTorrentByHash failed hash=${hashFromMagnet}: ${
              err?.message || String(err)
            }`,
          );
        }
      }
    }

    // torrent-change: use a single reusable category instead of creating many throwaway ones
    const category = 'Hypertube';

    if (isMagnet) {
      const payload = new URLSearchParams({
        urls: magnetOrUrl,
        savepath: savePath || this.moviesPath,
        sequentialDownload: 'true',
        firstLastPiecePriority: 'true',
        category,
      });

      const res = await this.api.post('/torrents/add', payload.toString(), {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          ...this.authHeaders,
        },
        validateStatus: () => true,
      });
      if (res.status < 200 || res.status >= 300) {
        this.logger.error(
          `addTorrent: /torrents/add magnet failed status=${res.status} body=${JSON.stringify(
            res.data,
          )}`,
        );
      } else {
        this.logger.debug(
          `addTorrent: /torrents/add magnet accepted status=${res.status}`,
        );
      }
    } else {
      try {
        const fileRes = await axios.get(magnetOrUrl, {
          responseType: 'arraybuffer',
        });
        const form = new FormData();
        form.append('torrents', fileRes.data, {
          filename: 'download.torrent',
          contentType: 'application/x-bittorrent',
        });
        form.append('savepath', savePath || this.moviesPath);
        form.append('sequentialDownload', 'true');
        form.append('firstLastPiecePriority', 'true');
        form.append('category', category);

        const res = await this.api.post('/torrents/add', form, {
          headers: {
            ...form.getHeaders(),
            ...this.authHeaders,
          },
          validateStatus: () => true,
        });
        if (res.status < 200 || res.status >= 300) {
          this.logger.error(
            `addTorrent: /torrents/add file failed status=${res.status} body=${JSON.stringify(
              res.data,
            )}`,
          );
        } else {
          this.logger.debug(
            `addTorrent: /torrents/add file accepted status=${res.status}`,
          );
        }
      } catch (err: any) {
        this.logger.error(
          `Failed to download or upload .torrent from url=${magnetOrUrl}: ${
            err?.message || String(err)
          }`,
        );
        throw err;
      }
    }

    if (isMagnet) {
      if (!hashFromMagnet) {
        hashFromMagnet = this.extractHashFromMagnet(magnetOrUrl);
      }
      if (hashFromMagnet) {
        this.logger.debug(`Extracted torrent hash from magnet: ${hashFromMagnet}`);
        await this.configureTorrentForStreaming(hashFromMagnet);
        return hashFromMagnet;
      }

      const byMagnet = await this.findTorrentByMagnet(magnetOrUrl);
      if (byMagnet?.hash) {
        await this.resumeTorrent(byMagnet.hash).catch(() => {});
        await this.configureTorrentForStreaming(byMagnet.hash);
        return byMagnet.hash;
      }
    }

    const byCategory = await this.findTorrentByCategory(category);
    if (byCategory?.hash) {
      await this.configureTorrentForStreaming(byCategory.hash);
      return byCategory.hash;
    }

    this.logger.warn('addTorrent: unable to determine torrent hash from magnet/url or client info');
    return null;
  }

  // Used by /v1/movies/:id/stream and /v1/movies/:id/torrent-activity (forces sequential download).
  async enableSequentialDownload(hash: string) {
    await this.ensureSession();
    await this.api.post(
      '/torrents/toggleSequentialDownload',
      new URLSearchParams({ hashes: hash }).toString(),
      {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          ...this.authHeaders,
        },
      },
    );
    return true;
  }

  // Used by /v1/movies/:id/stream and /v1/movies/:id/torrent-activity (prioritizes first/last pieces).
  async enableFirstLastPiecePriority(hash: string) {
    await this.ensureSession();
    await this.api.post(
      '/torrents/toggleFirstLastPiecePrio',
      new URLSearchParams({ hashes: hash }).toString(),
      {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          ...this.authHeaders,
        },
      },
    );
    return true;
  }

  private async configureTorrentForStreaming(hash: string) {
    await this.enableSequentialDownload(hash).catch((err) => {
      this.logger.debug(
        `configureTorrentForStreaming: toggleSequentialDownload failed hash=${hash} err=${
          err?.message || String(err)
        }`,
      );
    });
    await this.enableFirstLastPiecePriority(hash).catch((err) => {
      this.logger.debug(
        `configureTorrentForStreaming: toggleFirstLastPiecePrio failed hash=${hash} err=${
          err?.message || String(err)
        }`,
      );
    });

    // Ensure any per-torrent share limits cannot trigger automatic removal.
    await this.disableShareLimits(hash).catch((err: any) => {
      this.logger.debug(
        `configureTorrentForStreaming: disableShareLimits failed hash=${hash} err=${
          err?.message || String(err)
        }`,
      );
    });

    // Best-effort verification: if flags are still off, try toggling again.
    try {
      const res = await this.api.get('/torrents/info', {
        params: { hashes: hash },
        headers: this.authHeaders,
      });
      const t = Array.isArray(res.data) ? res.data[0] : null;
      if (t) {
        if (t.seq_dl === false) {
          await this.enableSequentialDownload(hash).catch(() => {});
        }
        if (t.f_l_piece_prio === false) {
          await this.enableFirstLastPiecePriority(hash).catch(() => {});
        }
      }
    } catch (err: any) {
      this.logger.debug(
        `configureTorrentForStreaming: verification failed hash=${hash} err=${
          err?.message || String(err)
        }`,
      );
    }
  }

  // Used by /v1/movies/:id/stream and /v1/movies/:id/torrent-activity (pauses torrent).
  async pauseTorrent(hash: string) {
    await this.ensureSession();
    const payload = new URLSearchParams({ hashes: hash }).toString();
    const headers = {
      'Content-Type': 'application/x-www-form-urlencoded',
      ...this.authHeaders,
    };

    // Newer WebUI API (5.x): stop
    let res = await this.api.post('/torrents/stop', payload, {
      headers,
      validateStatus: () => true,
    });

    // Fallback for older WebUI API (4.x): pause, command/pause
    if (res.status === 404 || res.status === 405 || res.status === 400) {
      this.logger.debug(
        `pauseTorrent: /torrents/stop unsupported (status=${res.status}), trying /torrents/pause`,
      );
      res = await this.api.post('/torrents/pause', payload, {
        headers,
        validateStatus: () => true,
      });
      if (res.status === 404 || res.status === 405 || res.status === 400) {
        this.logger.debug(
          `pauseTorrent: /torrents/pause unsupported (status=${res.status}), trying /command/pause`,
        );
        res = await this.api.post('/command/pause', payload, {
          headers,
          validateStatus: () => true,
        });
      }
    }

    if (res.status < 200 || res.status >= 300) {
      this.logger.debug(
        `pauseTorrent: pause failed hash=${hash} status=${res.status} body=${JSON.stringify(
          res.data,
        )}`,
      );
      // As a fallback, try to "pause" by setting per‑torrent speed limits to zero.
      await this.setSpeedLimits(hash, 0, 0).catch(() => {});
    }
    return true;
  }

  /**
   * Clear any per-torrent ratio / seeding time limits so that qBittorrent
   * never auto-removes streaming torrents. Uses -1 to disable limits.
   */
  private async disableShareLimits(hash: string): Promise<void> {
    await this.ensureSession();
    const payload = new URLSearchParams({
      hashes: hash,
      ratioLimit: '-1',
      seedingTimeLimit: '-1',
    }).toString();
    const headers = {
      'Content-Type': 'application/x-www-form-urlencoded',
      ...this.authHeaders,
    };
    const res = await this.api.post('/torrents/setShareLimits', payload, {
      headers,
      validateStatus: () => true,
    });
    if (res.status < 200 || res.status >= 300) {
      this.logger.debug(
        `disableShareLimits: setShareLimits failed hash=${hash} status=${res.status} body=${JSON.stringify(
          res.data,
        )}`,
      );
    }
  }

  // Used by /v1/movies/:id/stream and /v1/movies/:id/torrent-activity (resumes torrent).
  async resumeTorrent(hash: string) {
    await this.ensureSession();
    const payload = new URLSearchParams({ hashes: hash }).toString();
    const headers = {
      'Content-Type': 'application/x-www-form-urlencoded',
      ...this.authHeaders,
    };

    // Newer WebUI API (5.x): start
    let res = await this.api.post('/torrents/start', payload, {
      headers,
      validateStatus: () => true,
    });

    // Fallback for older WebUI API (4.x): resume, command/resume
    if (res.status === 404 || res.status === 405 || res.status === 400) {
      this.logger.debug(
        `resumeTorrent: /torrents/start unsupported (status=${res.status}), trying /torrents/resume`,
      );
      res = await this.api.post('/torrents/resume', payload, {
        headers,
        validateStatus: () => true,
      });
      if (res.status === 404 || res.status === 405 || res.status === 400) {
        this.logger.debug(
          `resumeTorrent: /torrents/resume unsupported (status=${res.status}), trying /command/resume`,
        );
        res = await this.api.post('/command/resume', payload, {
          headers,
          validateStatus: () => true,
        });
      }
    }

    if (res.status < 200 || res.status >= 300) {
      this.logger.debug(
        `resumeTorrent: resume failed hash=${hash} status=${res.status} body=${JSON.stringify(
          res.data,
        )}`,
      );
      // As a fallback, remove per‑torrent speed limits (‑1 = no limit).
      await this.setSpeedLimits(hash, -1, -1).catch(() => {});
    }
    return true;
  }

  private async setSpeedLimits(hash: string, downloadLimit: number, uploadLimit: number) {
    await this.ensureSession();
    const headers = {
      'Content-Type': 'application/x-www-form-urlencoded',
      ...this.authHeaders,
    };

    if (typeof downloadLimit === 'number') {
      const dlPayload = new URLSearchParams({
        hashes: hash,
        limit: String(downloadLimit),
      }).toString();
      const dlRes = await this.api.post('/torrents/setDownloadLimit', dlPayload, {
        headers,
        validateStatus: () => true,
      });
      if (dlRes.status < 200 || dlRes.status >= 300) {
        this.logger.debug(
          `setSpeedLimits: setDownloadLimit failed hash=${hash} status=${dlRes.status} body=${JSON.stringify(
            dlRes.data,
          )}`,
        );
      }
    }

    if (typeof uploadLimit === 'number') {
      const ulPayload = new URLSearchParams({
        hashes: hash,
        limit: String(uploadLimit),
      }).toString();
      const ulRes = await this.api.post('/torrents/setUploadLimit', ulPayload, {
        headers,
        validateStatus: () => true,
      });
      if (ulRes.status < 200 || ulRes.status >= 300) {
        this.logger.debug(
          `setSpeedLimits: setUploadLimit failed hash=${hash} status=${ulRes.status} body=${JSON.stringify(
            ulRes.data,
          )}`,
        );
      }
    }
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

  private async evaluatePlayableFile(
    hash: string,
  ): Promise<{ ok: boolean; path?: string | null }> {
    let files: any[] = [];
    try {
      files = await this.getFiles(hash);
    } catch (err: any) {
      this.logger.debug(
        `evaluatePlayableFile: hash=${hash} failed to query files: ${
          err?.message || String(err)
        }`,
      );
      return { ok: false };
    }

    if (!files || files.length === 0) {
      this.logger.debug(`evaluatePlayableFile: hash=${hash} no files yet`);
      return { ok: false };
    }

    const target = this.selectTargetFile(files);
    if (!target) {
      this.logger.debug(
        `evaluatePlayableFile: hash=${hash} unable to select target`,
      );
      return { ok: false };
    }

    const filePath = path.join(this.moviesPath, target.name);
    const progress =
      typeof (target as any).progress === 'number' ? (target as any).progress : 0;
    const downloadedBytes = Math.floor(progress * target.size);

    let exists = false;
    try {
      await fs.promises.access(filePath, fs.constants.R_OK);
      exists = true;
    } catch {
      exists = false;
    }

    const baseMinSizeBytes = this.baseMinSizeBytes;
    const effectiveMinSize =
      typeof target.size === 'number' && target.size > 0
        ? Math.min(baseMinSizeBytes, target.size)
        : baseMinSizeBytes;

    // For small/short videos or nearly-complete downloads, allow
    // playback once we have most of the file, even if we have not
    // reached the strict byte threshold yet.
    const enoughForSmallFile =
      typeof target.size === 'number' &&
      target.size > 0 &&
      downloadedBytes >= target.size * 0.95;

    const ok =
      exists &&
      (downloadedBytes >= effectiveMinSize || enoughForSmallFile);

    this.logger.debug(
      `evaluatePlayableFile: hash=${hash} path=${filePath} ` +
        `exists=${exists} progress=${progress.toFixed(3)} downloaded=${downloadedBytes} ` +
        `size=${target.size} ok=${ok} minSize=${effectiveMinSize}`,
    );

    if (!ok) {
      return { ok: false };
    }

    return { ok: true, path: filePath };
  }

  // Used by /v1/movies/:id/stream (waits until the torrent has a playable video file).
  async waitForPlayableFile(
    hash: string,
    attempts = 20,
  ): Promise<string | null> {
    for (let i = 0; i < attempts; i++) {
      const result = await this.evaluatePlayableFile(hash);
      if (result.ok && result.path) {
        this.logger.log(
          `waitForPlayableFile: playable file ready hash=${hash} path=${result.path}`,
        );
        return result.path;
      }
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
    this.logger.warn(
      `waitForPlayableFile: timed out after ${attempts} attempts hash=${hash} minSize=${this.baseMinSizeBytes}`,
    );
    return null;
  }

  // Lightweight readiness probe used by the frontend before attaching
  // the streaming URL to the <video> element. This avoids hitting the
  // stream endpoint while the torrent is still spinning up.
  async probePlayableFile(hash: string): Promise<{ ready: boolean }> {
    const result = await this.evaluatePlayableFile(hash);
    return { ready: result.ok };
  }

  private selectTargetFile(files: any[]): any | null {
    if (!files || files.length === 0) return null;

    const videoFiles = files.filter((f: any) =>
      /\.(mp4|mkv|avi|mov|webm)$/i.test(f.name),
    );
    const candidates = videoFiles.length > 0 ? videoFiles : files;
    const target = candidates.sort((a: any, b: any) => b.size - a.size)[0];

    if (!target) return null;

    try {
        this.logger.debug(
          `selectTargetFile: name=${target.name} size=${target.size} progress=${
            typeof target.progress === 'number' ? target.progress.toFixed(3) : 'n/a'
          }`,
        );
    } catch {
      // ignore logging errors
    }

    return target;
  }

  private extractHashFromMagnet(magnet: string): string | null {
    const match = /btih:([0-9A-Fa-f]{40})/i.exec(magnet);
    if (!match) return null;
    return match[1].toUpperCase();
  }

  async getTorrentByHash(hash: string): Promise<any | null> {
    await this.ensureSession();
    const res = await this.api.get('/torrents/info', {
      params: { hashes: hash },
      headers: this.authHeaders,
    });
    const list = Array.isArray(res.data) ? res.data : [];
    return list[0] || null;
  }

  private async findTorrentByCategory(category: string): Promise<any | null> {
    await this.ensureSession();
    const res = await this.api.get('/torrents/info', {
      params: { filter: 'all', category },
      headers: this.authHeaders,
    });
    const list = Array.isArray(res.data) ? res.data : [];
    if (!list.length) return null;

    // torrent-change: when using a shared category, pick the most recently added torrent
    const latest = list.reduce((best: any | null, t: any) => {
      if (!best) return t;
      const a = typeof t.added_on === 'number' ? t.added_on : 0;
      const b = typeof best.added_on === 'number' ? best.added_on : 0;
      return a >= b ? t : best;
    }, null as any | null);

    return latest || null;
  }
}
