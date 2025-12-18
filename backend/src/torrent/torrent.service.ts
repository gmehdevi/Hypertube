import { Injectable } from '@nestjs/common';
import axios, { AxiosInstance, AxiosResponse } from 'axios';
import * as FormData from 'form-data';
import { ConfigService } from '@nestjs/config';
import * as path from 'path';
import * as fs from 'fs';
import {
	probePlayableFile as probePlayableFileHelper,
	waitForPlayableFile as waitForPlayableFileHelper,
} from './torrentFiles';

@Injectable()
export class TorrentService {
	private readonly api: AxiosInstance;
	private readonly moviesPath: string;
	private readonly moviesUid: number | null;
	private readonly moviesGid: number | null;
	private readonly torrentSavePaths = new Map<string, string>();

	private cookies: string[] = [];

	constructor(private readonly configService: ConfigService) {
		const host = this.configService.get<string>('QBITTORRENT_HOST', 'localhost');
		const port = this.configService.get<number>('QBITTORRENT_PORT', 8080);

		this.moviesPath = this.configService.get<string>('MOVIES_PATH', '/var/movies');
		const uid = this.configService.get<number>('MOVIES_UID', 1000 as any);
		const gid = this.configService.get<number>('MOVIES_GID', 1000 as any);
		this.moviesUid = Number.isFinite(uid) ? Number(uid) : null;
		this.moviesGid = Number.isFinite(gid) ? Number(gid) : null;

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
				throw new Error(`qBittorrent login failed (${res.status})`);
			}

			const setCookie = res.headers['set-cookie'] || [];
			if (!setCookie.length) {
				throw new Error('qBittorrent login succeeded but no SID cookie was captured');
			}

			this.cookies = setCookie;
			this.api.defaults.headers.Cookie = this.cookies.join('; ');

			// Log qBittorrent's configured save path to help debug path issues.
			try {
				const prefs = await this.api.get('/app/preferences', {
					headers: this.authHeaders,
				});
				const savePath =
					(prefs.data && (prefs.data.save_path || prefs.data['save_path'])) || 'n/a';
			} catch (prefErr: any) {
			}
		} catch (err: any) {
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
				return String(res.data);
			}

			return `HTTP ${res.status}`;
		} catch (err) {
			return null;
		}
	}


	// Used by /v1/movies/:id/stream and /v1/movies/:id/torrent-activity (adds or reuses a torrent).
	async addTorrent(magnetOrUrl: string, savePath?: string): Promise<string | null> {
		await this.ensureSession();
		const targetSavePath = savePath || this.moviesPath;
		await this.ensureWritableDir(targetSavePath);

		const isMagnet = magnetOrUrl.startsWith('magnet:');

		let hashFromMagnet: string | null = null;
		if (isMagnet) {
			hashFromMagnet = this.extractHashFromMagnet(magnetOrUrl);
			if (hashFromMagnet) {
				try {
					const existing = await this.getTorrentByHash(hashFromMagnet);
					if (existing) {
						this.rememberSavePath(hashFromMagnet, existing.save_path || existing.savePath || targetSavePath);
						await this.configureTorrentForStreaming(hashFromMagnet);
						return hashFromMagnet;
					}
				} catch (err: any) {
				}
			}
		}

		// torrent-change: use a single reusable category instead of creating many throwaway ones
		const category = 'Hypertube';

		if (isMagnet) {
			const payload = new URLSearchParams({
				urls: magnetOrUrl,
				savepath: targetSavePath,
				sequentialDownload: 'true',
				firstLastPiecePriority: 'true',
				category,
			});

			await this.api.post('/torrents/add', payload.toString(), {
				headers: {
					'Content-Type': 'application/x-www-form-urlencoded',
					...this.authHeaders,
				},
			});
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
				form.append('savepath', targetSavePath);
				form.append('sequentialDownload', 'true');
				form.append('firstLastPiecePriority', 'true');
				form.append('category', category);

				await this.api.post('/torrents/add', form, {
					headers: {
						...form.getHeaders(),
						...this.authHeaders,
					},
				});
			} catch (err: any) {
				throw err;
			}
		}

		if (isMagnet) {
			if (!hashFromMagnet) {
				hashFromMagnet = this.extractHashFromMagnet(magnetOrUrl);
			}
			if (hashFromMagnet) {
				this.rememberSavePath(hashFromMagnet, targetSavePath);
				await this.configureTorrentForStreaming(hashFromMagnet);
				return hashFromMagnet;
			}

			const byMagnet = await this.findTorrentByMagnet(magnetOrUrl);
			if (byMagnet?.hash) {
				this.rememberSavePath(byMagnet.hash, byMagnet.save_path || byMagnet.savePath || targetSavePath);
				await this.resumeTorrent(byMagnet.hash).catch(() => { });
				await this.configureTorrentForStreaming(byMagnet.hash);
				return byMagnet.hash;
			}
		}

		const byCategory = await this.findTorrentByCategory(category);
		if (byCategory?.hash) {
			this.rememberSavePath(byCategory.hash, byCategory.save_path || byCategory.savePath || targetSavePath);
			await this.configureTorrentForStreaming(byCategory.hash);
			return byCategory.hash;
		}

		return null;
	}

	// Used by /v1/movies/:id/stream and /v1/movies/:id/torrent-activity (forces sequential download).
	async enableSequentialDownload(hash: string) {
		await this.ensureSession();

		try {
			const torrent = await this.getTorrentByHash(hash);
			const seqValue = torrent?.seq_dl ?? torrent?.seqDL;
			const isSequential =
				seqValue === true ||
				seqValue === 'true' ||
				seqValue === 1;
			if (isSequential) {
				return true;
			}
		} catch {
		}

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

	// Used by /v1/movies/:id/stream and /v1/movies/:id/torrent-activity.
	async enableFirstLastPiecePriority(hash: string) {
		await this.ensureSession();
		try {
			const torrent = await this.getTorrentByHash(hash);
			const prioValue =
				torrent?.f_l_piece_prio ??
				torrent?.fLPiecePrio ??
				torrent?.firstLastPiecePrio ??
				torrent?.firstLastPiecePriority;
			const isPrioritized =
				prioValue === true ||
				prioValue === 'true' ||
				prioValue === 1;
			if (isPrioritized) {
				return true;
			}
		} catch {
		}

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
		await this.enableSequentialDownload(hash).catch(() => { });
		await this.enableFirstLastPiecePriority(hash).catch(() => { });
	}

	// Used by /v1/movies/:id/stream and /v1/movies/:id/torrent-activity (pauses torrent).
	async pauseTorrent(hash: string) {
		await this.ensureSession();
		const payload = new URLSearchParams({ hashes: hash }).toString();
		const headers = {
			'Content-Type': 'application/x-www-form-urlencoded',
			...this.authHeaders,
		};

		await this.api.post('/torrents/stop', payload, {
			headers,
			validateStatus: () => true,
		});
		return true;
	}

	/**
	 * Clear any per-torrent ratio / seeding time limits so that qBittorrent
	 * never auto-removes streaming torrents. Uses -1 to disable limits.
	 */
	private async disableShareLimits(_hash: string): Promise<void> {
		// No-op: rely on qBittorrent defaults and our own cleanup logic.
	}

	// Used by /v1/movies/:id/stream and /v1/movies/:id/torrent-activity (resumes torrent).
	async resumeTorrent(hash: string) {
		await this.ensureSession();
		const payload = new URLSearchParams({ hashes: hash }).toString();
		const headers = {
			'Content-Type': 'application/x-www-form-urlencoded',
			...this.authHeaders,
		};

		await this.api.post('/torrents/start', payload, {
			headers,
			validateStatus: () => true,
		});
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

	private rememberSavePath(hash: string, savePath?: string | null) {
		if (!hash || !savePath) return;
		this.torrentSavePaths.set(hash, savePath);
	}

	private async ensureWritableDir(dir: string) {
		try {
			await fs.promises.mkdir(dir, { recursive: true, mode: 0o775 });
		} catch {
			// ignore mkdir errors, will fail later if path unusable
		}
		if (this.moviesUid !== null || this.moviesGid !== null) {
			try {
				await fs.promises.chown(
					dir,
					this.moviesUid ?? 0,
					this.moviesGid ?? 0,
				);
			} catch {
				// ignore chown errors; fallback is permissive mode
			}
		}
	}

	getSavePathForMovie(movieId: string): string {
		return path.join(this.moviesPath, movieId);
	}

	private async getTorrentSavePath(hash: string): Promise<string | null> {
		const cached = this.torrentSavePaths.get(hash);
		if (cached) return cached;
		try {
			const info = await this.getTorrentByHash(hash);
			const savePath = info?.save_path || info?.savePath || null;
			if (savePath) {
				this.rememberSavePath(hash, savePath);
				return savePath;
			}
		} catch {
			// ignore lookup errors
		}
		return null;
	}

	private async getFiles(hash: string): Promise<any[]> {
		await this.ensureSession();
		const res = await this.api.get('/torrents/files', {
			params: { hash },
			headers: this.authHeaders,
		});
		return res.data || [];
	}

	// Lightweight readiness probe used before attaching the stream URL on the frontend.
	async probePlayableFile(hash: string): Promise<{ ready: boolean; path?: string }> {
		const savePath = (await this.getTorrentSavePath(hash)) || this.moviesPath;
		return probePlayableFileHelper(
			hash,
			savePath,
			(h) => this.getFiles(h),
		);
	}

	// Used by /v1/movies/:id/stream (waits until the torrent has a playable video file).
	async waitForPlayableFile(
		hash: string,
		attempts = 20,
	): Promise<string | null> {
		const savePath = (await this.getTorrentSavePath(hash)) || this.moviesPath;
		return waitForPlayableFileHelper(
			hash,
			attempts,
			savePath,
			(h) => this.getFiles(h),
		);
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
