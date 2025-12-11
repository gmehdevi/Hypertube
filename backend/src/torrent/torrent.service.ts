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
				`Torrent client ping failed (network or login error): ${(err as any)?.message || String(err)}`,
			);
			return null;
		}
	}


	async addTorrent(magnet: string, savePath?: string): Promise<string | null> {
		await this.ensureSession();

		// Extraire le hash du magnet
		const hash = this.extractHashFromMagnet(magnet);
		this.logger.log(`Adding torrent: ${magnet.substring(0, 120)}... hash=${hash}`);

		// Si pas de hash (pas un magnet), rejeter
		if (!hash) {
			this.logger.warn(`Not a valid magnet link: ${magnet}`);
			return null;
		}

		const payload = new URLSearchParams({
			urls: magnet,
			savepath: savePath || this.moviesPath,
			paused: 'false',
			sequentialDownload: 'true',
			firstLastPiecePrio: 'true',
		});

		const res = await this.api.post('/torrents/add', payload.toString(), {
			headers: {
				'Content-Type': 'application/x-www-form-urlencoded',
			},
			validateStatus: () => true,
		});

		if (res.status !== 200) {
			this.logger.error(`Failed to add torrent: status=${res.status}`);
			return null;
		}

		// Attendre que le torrent apparaisse
		await new Promise(resolve => setTimeout(resolve, 2000));

		// Vérifier l'état du torrent
		const torrent = await this.findTorrentByHash(hash);
		if (torrent) {
			this.logger.log(
				`Torrent added: hash=${hash} state=${torrent.state} name=${torrent.name} ` +
				`progress=${(torrent.progress * 100).toFixed(2)}% dlspeed=${(torrent.dlspeed / 1024).toFixed(2)} KB/s ` +
				`peers=${torrent.num_leechs} seeds=${torrent.num_seeds} sequential=${torrent.seq_dl}`
			);

			// Si le torrent est en erreur ou en pause, loguer l'erreur
			if (torrent.state === 'error') {
				this.logger.error(`Torrent is in error state! Check qBittorrent logs and /var/movies permissions`);
			} else if (torrent.state.includes('paused')) {
				this.logger.warn(`Torrent is paused despite paused=false parameter`);
			}

			return hash;
		}

		this.logger.warn(`Torrent not found after add, returning extracted hash=${hash}`);
		return null;
	}

	private extractHashFromMagnet(magnet: string): string {
		const match = magnet.match(/btih:([a-fA-F0-9]{40})/i);
		return match ? match[1].toLowerCase() : '';
	}

	async getTorrentFilePath(hash: string): Promise<string | null> {
		await this.ensureSession();
		const files = await this.getFiles(hash);
		if (!files || files.length === 0) {
			console.error(`No files found for torrent hash=${hash}`);
			return null;
		}

		const videoFiles = files.filter((f: any) =>
			/\.(mp4|mkv|avi|mov|webm|flv|wmv|m4v|mpg|mpeg|3gp)$/i.test(f.name),
		);

		// afficher tout les fichiers pour debug format

		if (videoFiles.length === 0) {
			this.logger.warn(`No video files found in torrent hash=${hash}`);
		} else {
			this.logger.log(`Video files in torrent hash=${hash}:`);
			videoFiles.forEach((f: any, index: number) => {
				this.logger.log(`  ${index + 1}: ${f.name} (${f.size} bytes)`);
			});
		}

		// Choisir le plus gros fichier vidéo

		const target = (videoFiles).sort(
			(a: any, b: any) => b.size - a.size,
		)[0];

		const fullPath = path.join(this.moviesPath, target.name);
		return fullPath;
	}

	private async findTorrentByHash(hash: string): Promise<any | null> {
		await this.ensureSession();
		const res = await this.api.get('/torrents/info', {
			params: { filter: 'all', hashes: hash },
			validateStatus: () => true,
		});
		if (res.status !== 200) return null;
		return res.data?.[0] || null;
	}

	private async getFiles(hash: string): Promise<any[]> {
		await this.ensureSession();
		const res = await this.api.get('/torrents/files', {
			params: { hash },
			validateStatus: () => true,
		});
		if (res.status !== 200) {
			return [];
		}
		return res.data || [];
	}

	async getFilesByHash(hash: string): Promise<any[]> {
		return this.getFiles(hash);
	}

	async waitForPlayableFile(
		hash: string,
		minSizeBytes = 5 * 1024 * 1024,
		attempts = 5,
	): Promise<string | null> {
		this.logger.log(`Waiting for playable file hash=${hash} minSize=${(minSizeBytes / 1024 / 1024).toFixed(2)}MB maxAttempts=${attempts}`);

		let lastFilePath: string | null = null;
		let consecutiveNoFiles = 0;

		for (let i = 0; i < attempts; i++) {
			try {
				const filePath = await this.getTorrentFilePath(hash);
				if (filePath) {
					consecutiveNoFiles = 0; // Reset
					lastFilePath = filePath;
					const stat = await fs.promises.stat(filePath).catch(() => null);
					if (stat) {
						const sizeMB = (stat.size / 1024 / 1024).toFixed(2);
						const minMB = (minSizeBytes / 1024 / 1024).toFixed(2);

						if (stat.size >= minSizeBytes) {
							this.logger.log(`File ready for streaming: ${filePath} (${sizeMB}MB)`);
							return filePath;
						}

						// Log toutes les 10 tentatives pour éviter le spam
						if (i % 10 === 0 || i < 5) {
							this.logger.debug(`File ${sizeMB}MB / ${minMB}MB required (attempt ${i + 1}/${attempts})`);
						}
					} else {
						if (i < 5 || i % 10 === 0) {
							this.logger.debug(`File path exists but not on disk yet: ${filePath} (attempt ${i + 1}/${attempts})`);
						}
					}
				} else {
					this.logger.debug(`No file path found yet for hash=${hash}`);
					return null;
				}
			} catch (err) {
				this.logger.debug(`Error checking file (attempt ${i + 1}/${attempts}): ${err}`);
			}

			await new Promise((resolve) => setTimeout(resolve, 2000));
		}

		// Si on a trouvé un fichier (même s'il n'atteint pas la taille minimum), le retourner
		if (lastFilePath) {
			const stat = await fs.promises.stat(lastFilePath).catch(() => null);
			if (stat && stat.size > 0) {
				const sizeMB = (stat.size / 1024 / 1024).toFixed(2);
				this.logger.log(`Timeout reached but file exists: ${lastFilePath} (${sizeMB}MB) - streaming anyway`);
				return lastFilePath;
			}
		}

		this.logger.warn(`Timeout waiting for playable file hash=${hash} - no file found`);
		return null;
	}
}
