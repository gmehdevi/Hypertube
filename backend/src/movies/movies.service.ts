import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Movie } from './entities/movie.entity';
import { QueryMoviesDto } from './dto/query-movies.dto';
import type { Paginated } from '@hypertube/shared/types';
import { UserMovieStatus } from '../user-status/entities/user-movie-status.entity';
import { Response } from 'express';
import { StreamingService } from '../streaming/streaming.service';
import { SubtitlesService } from '../subtitles/subtitles.service';
import { TorrentSessionService } from '../torrent/torrent-session.service';
import { MoviesCatalogService } from './movies-catalog.service';
import { MovieTorrentsService } from './movie-torrents.service';
import { isUUID } from 'class-validator';

@Injectable()
export class MoviesService {
	constructor(
		@InjectRepository(Movie) private movieRepo: Repository<Movie>,
		@InjectRepository(UserMovieStatus) private statRepo: Repository<UserMovieStatus>,
		private catalog: MoviesCatalogService,
		private torrentDiscovery: MovieTorrentsService,
		private streamSvc: StreamingService,
		private subs: SubtitlesService,
		private torrentActivity: TorrentSessionService,
	) { }

	async findAll(q: QueryMoviesDto, uid?: string, lang?: string): Promise<Paginated<Movie>> {
		const page = q.page || 1;
		const { items: catalogItems, hasMore: catalogHasMore } = await this.catalog.list(q, lang);
		let items = catalogItems;
		let hasMore = catalogHasMore;

		await this.attachStatuses(items, uid);

		if (uid && q.favoritesOnly) {
			items = items.filter((movie) => (movie as any).userStatus?.favorite);
			hasMore = false;
		}

		return {
			items,
			page,
			pageSize: items.length,
			total: items.length,
			hasMore,
		};
	}


	async findOne(
		id: string,
		uid?: string,
		lang?: string,
		options?: { skipTorrentEnrich?: boolean },
	): Promise<Movie> {
		if (isUUID(id)) {
			const byId = await this.movieRepo.findOne({ where: { id } });
			if (byId) {
				if (!options?.skipTorrentEnrich) {
					await this.torrentDiscovery.enrich(byId);
				}
				const movie = await this.attachStatus(byId, uid);
				return movie;
			}
		}

		const bySlug = await this.movieRepo.findOne({ where: { slug: id } });
		if (bySlug) {
			if (!options?.skipTorrentEnrich) {
				await this.torrentDiscovery.enrich(bySlug);
			}
			const movie = await this.attachStatus(bySlug, uid);
			return movie;
		}

		const fromCatalog = await this.catalog.resolveById(id, lang);
		if (!fromCatalog) {
			throw new NotFoundException('Movie not found');
		}
		if (!options?.skipTorrentEnrich) {
			await this.torrentDiscovery.enrich(fromCatalog);
		}
		const movie = await this.attachStatus(fromCatalog, uid);
		return movie;
	}


	async listSubtitles(id: string, lang?: string) {
		const movie = await this.findOne(id, undefined, lang, {
			skipTorrentEnrich: true,
		});
		return this.subs.listTracksForMovie(movie, lang);
	}

	async activateTorrentActivity(
		id: string,
		userId: string,
		torrentIndex: number,
		lang?: string,
	): Promise<{ hash: string | null }> {
		const movie = await this.findOne(id, userId, lang);
		const torrents = movie.torrents || [];
		if (!Number.isInteger(torrentIndex) || torrentIndex < 0 || torrentIndex >= torrents.length) {
			throw new NotFoundException('Invalid torrent selection');
		}
		const selected = torrents[torrentIndex];
		const link = selected.magnet || selected.url;
		if (!link) {
			throw new NotFoundException('Selected torrent has no magnet/url');
		}
		const hash = await this.torrentActivity.activateForUser(movie.id, userId, link);
		// When no hash can be obtained (e.g. qBittorrent did not
		// materialise the torrent yet), surface a null hash instead of
		// throwing so that the frontend can treat this as "no torrents"
		// without triggering a server error.
		return { hash: hash ?? null };
	}

	async deactivateTorrentActivity(id: string, userId: string, hash: string) {
		// Resolve the canonical internal movie identifier so that the
		// torrent session key matches the one used during activation.
		// This is important for movies whose public route uses a slug
		// while their internal ID is a UUID.
		const movie = await this.findOne(id, userId, undefined, {
			skipTorrentEnrich: true,
		});
		const stopped = await this.torrentActivity.deactivateForUser(userId, movie.id, hash);
		if (stopped) {
			this.streamSvc.teardownHlsSession(movie.id, hash);
		}
		return { hash };
	}

	/**
	 * Lightweight readiness check used by the frontend before attaching
	 * the streaming URL to the <video> element. This avoids hitting the
	 * /stream endpoint while the torrent is still starting, which would
	 * otherwise cause 5xx responses and media errors in the browser.
	 */
	async streamCheck(
		id: string,
		userId?: string,
		lang?: string,
		torrentIndex?: number,
	): Promise<{ ready: boolean; stalled?: boolean }> {
		const movie = await this.findOne(id, userId, lang);

		let activeHash: string | null = null;
		if (userId) {
			activeHash = this.torrentActivity.getActiveHashForUserAndMovie(userId, movie.id);
		}

		if (!activeHash) {
			return { ready: false };
		}

		const probe = await this.streamSvc.probeReady(movie, activeHash);
		return {
			ready: Boolean(probe?.ready),
			stalled: probe?.stalled || undefined,
		};
	}

	async stream(
		id: string,
		res: Response,
		range?: string,
		lang?: string,
		torrentIndex?: number,
		userId?: string,
	) {
		const movie = await this.findOne(id, userId, lang);

		const activeHash = await this.ensureActiveHashForPlayback(
			movie,
			userId,
			typeof torrentIndex === 'number' ? torrentIndex : undefined,
			'stream',
		);

		// Compute a default resume position based on the attached user
		// status, so the streaming layer can later honour it without
		// having to know how progress is persisted.
		let startAtSeconds: number | undefined;
		const status = (movie as any).userStatus as UserMovieStatus | undefined;
		if (status?.progressSeconds && status.progressSeconds > 0) {
			const totalSeconds =
				movie.durationSeconds ??
				(typeof movie.runtimeMinutes === 'number' && movie.runtimeMinutes > 0
					? movie.runtimeMinutes * 60
					: null);
			if (totalSeconds && status.progressSeconds >= totalSeconds * 0.95) {
				// Progress is effectively at the end; treat this as "finished"
				// and default to starting from the beginning.
				startAtSeconds = 0;
			} else {
				startAtSeconds = status.progressSeconds;
			}
		} else if (status?.watched) {
			// If the movie is marked as watched but we have no reliable
			// progressSeconds, prefer starting from the beginning rather
			// than resuming near an unknown position.
			startAtSeconds = 0;
		}

		// Debug hook for future resume‑playback implementation. This logs
		// the user/movie/torrent triple together with the current progress
		// so that we can later wire a proper "resume from last position"
		// feature on top of this data.
		if (userId && activeHash) {
			const progressSeconds = status?.progressSeconds ?? 0;
			const watched = status?.watched ?? false;
			const durationSeconds = movie.durationSeconds ?? null;
		}

		return this.streamSvc.stream(
			movie,
			res,
			range,
			lang,
			activeHash || undefined,
			startAtSeconds,
		);
	}

	async streamHls(
		id: string,
		res: Response,
		lang?: string,
		torrentIndex?: number,
		userId?: string,
		authToken?: string,
	) {
		const movie = await this.findOne(id, userId, lang);

		const activeHash = await this.ensureActiveHashForPlayback(
			movie,
			userId,
			typeof torrentIndex === 'number' ? torrentIndex : undefined,
			'streamHls',
		);

		return this.streamSvc.streamHlsManifest(
			movie,
			res,
			lang,
			activeHash || undefined,
			typeof torrentIndex === 'number' ? torrentIndex : undefined,
			authToken,
		);
	}

	async streamHlsSegment(
		id: string,
		segment: string,
		res: Response,
		lang?: string,
		torrentIndex?: number,
		userId?: string,
	) {
		const movie = await this.findOne(id, userId, lang);

		const activeHash = await this.ensureActiveHashForPlayback(
			movie,
			userId,
			typeof torrentIndex === 'number' ? torrentIndex : undefined,
			'streamHlsSegment',
		);

		return this.streamSvc.streamHlsSegment(
			movie,
			segment,
			res,
			lang,
			activeHash || undefined,
		);
	}

	private async attachStatuses(m: Movie[], uid?: string) {
		if (!uid) return;
		const ids = m.map((x) => x.id);
		if (!ids.length) return;
		const rows = await this.statRepo.find({ where: { userId: uid, movieId: In(ids as string[]) } });
		const map = new Map(rows.map((x) => [x.movieId, x]));
		m.forEach((x) => ((x as any).userStatus = map.get(x.id)));
	}

	private async attachStatus(m: Movie, uid?: string) {
		await this.attachStatuses([m], uid);
		return m;
	}

	private async ensureActiveHashForPlayback(
		movie: Movie,
		userId: string | undefined,
		torrentIndex: number | undefined,
		context: 'stream' | 'streamHls' | 'streamHlsSegment',
	): Promise<string | null> {
		let activeHash: string | null = null;

		if (userId) {
			activeHash = this.torrentActivity.getActiveHashForUserAndMovie(userId, movie.id);
		}

		if (!activeHash && userId != null && typeof torrentIndex === 'number') {
			const torrents = movie.torrents || [];
			if (Number.isInteger(torrentIndex) && torrentIndex >= 0 && torrentIndex < torrents.length) {
				const selected = torrents[torrentIndex];
				const link = selected.magnet || selected.url;
				if (link) {
					try {
						activeHash = await this.torrentActivity.activateForUser(movie.id, userId, link);
					} catch (err: any) {
					}
				}
			}
		}

		return activeHash;
	}
}
