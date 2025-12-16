import { Injectable, Logger, NotFoundException } from '@nestjs/common';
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
	private logger = new Logger(MoviesService.name);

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
	) {
		this.logger.debug(
			`activateTorrentActivity: movieId=${id} userId=${userId} torrentIndex=${torrentIndex} lang=${lang}`,
		);
		const movie = await this.findOne(id, userId, lang);
		const torrents = movie.torrents || [];
		if (!Number.isInteger(torrentIndex) || torrentIndex < 0 || torrentIndex >= torrents.length) {
			this.logger.warn(
				`activateTorrentActivity: invalid torrentIndex=${torrentIndex} for movieId=${id} torrents=${torrents.length}`,
			);
			throw new NotFoundException('Invalid torrent selection');
		}
		const selected = torrents[torrentIndex];
		const link = selected.magnet || selected.url;
		if (!link) {
			this.logger.warn(
				`activateTorrentActivity: selected torrent has no magnet/url movieId=${id} index=${torrentIndex}`,
			);
			throw new NotFoundException('Selected torrent has no magnet/url');
		}
		this.logger.debug(
			`activateTorrentActivity: starting torrent activity movieId=${id} userId=${userId} ` +
			`index=${torrentIndex} source=${selected.source} type=${selected.type} link=${link}`,
		);
		try {
			const hash = await this.torrentActivity.activateForUser(movie.id, userId, link);
			this.logger.debug(
				`activateTorrentActivity: torrent activity started movieId=${id} userId=${userId} hash=${hash}`,
			);
			return { hash };
		} catch (err: any) {
			this.logger.error(
				`activateTorrentActivity: failed to activate torrent for movieId=${id} userId=${userId} ` +
				`index=${torrentIndex} link=${link}: ${err?.message || String(err)}`,
			);
			throw err;
		}
	}

	async deactivateTorrentActivity(id: string, userId: string, hash: string) {
		await this.torrentActivity.deactivateForUser(userId, hash);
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
	): Promise<{ ready: boolean }> {
		const movie = await this.findOne(id, userId, lang);

		this.logger.debug(
			`MoviesService.streamCheck: movieId=${movie.id} slug=${movie.slug} ` +
			`userId=${userId || 'n/a'} torrentIndex=${torrentIndex}`,
		);

		let activeHash: string | null = null;
		if (userId) {
			activeHash = this.torrentActivity.getActiveHashForUserAndMovie(userId, movie.id);
		}

		if (!activeHash) {
			this.logger.debug(
				`MoviesService.streamCheck: no active torrent for movieId=${movie.id} userId=${userId || 'n/a'
				}`,
			);
			return { ready: false };
		}

		const probe = await this.streamSvc.probeReady(movie, activeHash);
		return { ready: Boolean(probe?.ready) };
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

		this.logger.debug(
			`MoviesService.stream: resolved movieId=${movie.id} slug=${movie.slug} ` +
			`torrents=${movie.torrents?.length || 0} requestedTorrentIndex=${torrentIndex}`,
		);

		let activeHash: string | null = null;
		if (userId) {
			activeHash = this.torrentActivity.getActiveHashForUserAndMovie(userId, movie.id);
		}

		if (!activeHash && userId && typeof torrentIndex === 'number') {
			const torrents = movie.torrents || [];
			if (
				Number.isInteger(torrentIndex) &&
				torrentIndex >= 0 &&
				torrentIndex < torrents.length
			) {
				const selected = torrents[torrentIndex];
				const link = selected.magnet || selected.url;
				if (link) {
					this.logger.debug(
						`MoviesService.stream: no active hash, starting on-demand torrent ` +
						`movieId=${id} userId=${userId} index=${torrentIndex} ` +
						`source=${selected.source} type=${selected.type}`,
					);
					try {
						activeHash = await this.torrentActivity.activateForUser(movie.id, userId, link);
					} catch (err: any) {
						this.logger.debug(
							`MoviesService.stream: on-demand activateForUser failed movieId=${id} ` +
							`userId=${userId} index=${torrentIndex} err=${err?.message || String(err)
							}`,
						);
					}
				} else {
					this.logger.debug(
						`MoviesService.stream: fallback torrent has no magnet/url movieId=${id} index=${torrentIndex}`,
					);
				}
			} else {
				this.logger.debug(
					`MoviesService.stream: invalid fallback torrentIndex=${torrentIndex} movieId=${id} ` +
					`torrents=${torrents.length}`,
				);
			}
		} else if (!activeHash && userId && typeof torrentIndex !== 'number') {
			this.logger.debug(
				`MoviesService.stream: no active hash and no torrentIndex provided for movieId=${id} ` +
				`userId=${userId}; will not auto-start torrent`,
			);
		}

		this.logger.debug(
			`MoviesService.stream: movieId=${id} userId=${userId} ` +
			`lang=${lang} requestedTorrentIndex=${torrentIndex} activeHash=${activeHash || 'n/a'}`,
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
			this.logger.debug(
				`ResumeHint: userId=${userId} movieId=${movie.id} slug=${movie.slug} ` +
				`hash=${activeHash} progressSeconds=${progressSeconds} ` +
				`watched=${watched} durationSeconds=${durationSeconds}`,
			);
		}

		if (userId) {
			this.logger.log(
				`Playback: userId=${userId} movieId=${movie.id} slug=${movie.slug} hash=${activeHash || 'n/a'}`,
			);
		} else {
			this.logger.log(
				`Playback: anonymous movieId=${movie.id} slug=${movie.slug} hash=${activeHash || 'n/a'}`,
			);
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

		this.logger.debug(
			`MoviesService.streamHls: movieId=${movie.id} slug=${movie.slug} ` +
			`requestedTorrentIndex=${torrentIndex}`,
		);

		let activeHash: string | null = null;
		if (userId) {
			activeHash = this.torrentActivity.getActiveHashForUserAndMovie(userId, movie.id);
		}

		if (!activeHash && userId && typeof torrentIndex === 'number') {
			const torrents = movie.torrents || [];
			if (Number.isInteger(torrentIndex) && torrentIndex >= 0 && torrentIndex < torrents.length) {
				const selected = torrents[torrentIndex];
				const link = selected.magnet || selected.url;
				if (link) {
					this.logger.debug(
						`MoviesService.streamHls: no active hash, starting torrent movieId=${id} ` +
						`userId=${userId} index=${torrentIndex} source=${selected.source} type=${selected.type}`,
					);
					try {
						activeHash = await this.torrentActivity.activateForUser(movie.id, userId, link);
					} catch (err: any) {
						this.logger.debug(
							`MoviesService.streamHls: activateForUser failed movieId=${id} userId=${userId} ` +
							`index=${torrentIndex} err=${err?.message || String(err)}`,
						);
					}
				} else {
					this.logger.debug(
						`MoviesService.streamHls: selected torrent has no magnet/url movieId=${id} index=${torrentIndex}`,
					);
				}
			} else {
				this.logger.debug(
					`MoviesService.streamHls: invalid torrentIndex=${torrentIndex} movieId=${id} torrents=${torrents.length}`,
				);
			}
		}

		this.logger.debug(
			`MoviesService.streamHls: movieId=${id} userId=${userId} lang=${lang} ` +
			`requestedTorrentIndex=${torrentIndex} activeHash=${activeHash || 'n/a'}`,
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

		let activeHash: string | null = null;
		if (userId) {
			activeHash = this.torrentActivity.getActiveHashForUserAndMovie(userId, movie.id);
		}

		if (!activeHash && userId && typeof torrentIndex === 'number') {
			const torrents = movie.torrents || [];
			if (Number.isInteger(torrentIndex) && torrentIndex >= 0 && torrentIndex < torrents.length) {
				const selected = torrents[torrentIndex];
				const link = selected.magnet || selected.url;
				if (link) {
					this.logger.debug(
						`MoviesService.streamHlsSegment: no active hash, starting torrent movieId=${id} ` +
						`userId=${userId} index=${torrentIndex} source=${selected.source} type=${selected.type}`,
					);
					try {
						activeHash = await this.torrentActivity.activateForUser(movie.id, userId, link);
					} catch (err: any) {
						this.logger.debug(
							`MoviesService.streamHlsSegment: activateForUser failed movieId=${id} userId=${userId} ` +
							`index=${torrentIndex} err=${err?.message || String(err)}`,
						);
					}
				} else {
					this.logger.debug(
						`MoviesService.streamHlsSegment: selected torrent has no magnet/url movieId=${id} index=${torrentIndex}`,
					);
				}
			} else {
				this.logger.debug(
					`MoviesService.streamHlsSegment: invalid torrentIndex=${torrentIndex} movieId=${id} torrents=${torrents.length}`,
				);
			}
		}

		this.logger.debug(
			`MoviesService.streamHlsSegment: movieId=${id} userId=${userId} lang=${lang} ` +
			`segment=${segment} activeHash=${activeHash || 'n/a'}`,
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
}
