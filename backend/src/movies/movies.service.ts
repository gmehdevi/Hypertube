import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import axios from 'axios';
import { ConfigService } from '@nestjs/config';
import { Movie } from './entities/movie.entity';
import { CreateMovieDto } from './dto/create-movie.dto';
import { QueryMoviesDto } from './dto/query-movies.dto';
import type { Paginated } from '@hypertube/shared/types';
import { isUUID } from 'class-validator';
import { UserMovieStatus } from '../user-status/entities/user-movie-status.entity';
import * as TorrentSearchApi from 'torrent-search-api';
import type { Torrent, TorrentProvider } from 'torrent-search-api';
import { Response } from 'express';
import { StreamingService } from '../streaming/streaming.service';
import { SubtitlesService } from '../subtitles/subtitles.service';

@Injectable()
export class MoviesService {
  private logger = new Logger(MoviesService.name);

  constructor(
    @InjectRepository(Movie) private movieRepo: Repository<Movie>,
    @InjectRepository(UserMovieStatus) private statRepo: Repository<UserMovieStatus>,
    private config: ConfigService,
    private streamSvc: StreamingService,
    private subs: SubtitlesService,
  ) {
    try {
      TorrentSearchApi.enablePublicProviders();
      if (!TorrentSearchApi.isProviderActive('Yts')) TorrentSearchApi.enableProvider('Yts');
    } catch {}
  }

  private tmdbToken = this.config.get('TMDB_ACCESS_TOKEN');
  private lang(l?: string) {
    if (!l) return undefined;
    if (l.startsWith('fr')) return 'fr-FR';
    if (l.startsWith('en')) return 'en-US';
    return l;
  }

  private async tmdb<T>(path: string, params?: any) {
    if (!this.tmdbToken) return null;
    try {
      const res = await axios.get<T>(`https://api.themoviedb.org/3${path}`, {
        headers: { Authorization: `Bearer ${this.tmdbToken}` },
        params,
      });
      return res.data;
    } catch {
      return null;
    }
  }

  private item(i: any): Movie {
    const releaseDate: string | null = i.release_date || i.first_air_date || null;
    const year = releaseDate ? Number(String(releaseDate).slice(0, 4)) : undefined;

    const runtimeMinutes: number | undefined =
      typeof i.runtime === 'number'
        ? i.runtime
        : Array.isArray(i.episode_run_time) && i.episode_run_time.length > 0
        ? i.episode_run_time[0]
        : undefined;

    const genres: string[] | undefined = Array.isArray(i.genres)
      ? i.genres.map((g: any) => g?.name).filter(Boolean)
      : undefined;
  
    return {
      id: String(i.id),
      slug: String(i.id),
      title: i.title || i.original_title || i.name || i.original_name,
      originalTitle: i.original_title || i.original_name || undefined,
      synopsis: i.overview,
      posterUrl: i.poster_path ? `https://image.tmdb.org/t/p/w500${i.poster_path}` : undefined,
      backdropUrl: i.backdrop_path ? `https://image.tmdb.org/t/p/w780${i.backdrop_path}` : undefined,
      rating: i.vote_average,
      year,
      runtimeMinutes,
      genres,
      subtitleLanguages: [],
      createdAt: new Date(),
      updatedAt: new Date(),
      sources: [{ source: 'tmdb', id: String(i.id) }],
      commentCount: 0,
    } as Movie;
  }
  

  private async listPopular(p: number, lang?: string) {
    const res = await this.tmdb<any>('/movie/popular', { page: p, language: this.lang(lang) });
    return res?.results?.map((r: any) => this.item(r)) ?? [];
  }

  private async listSearch(q: string, p: number, lang?: string) {
    const res = await this.tmdb<any>('/search/movie', { query: q, page: p, include_adult: false, language: this.lang(lang) });
    return res?.results?.map((r: any) => this.item(r)) ?? [];
  }

  async findAll(q: QueryMoviesDto, uid?: string, lang?: string): Promise<Paginated<Movie>> {
    const page = q.page || 1;
    const res: Movie[] = q.search
      ? await this.listSearch(q.search.trim(), page, lang)
      : await this.listPopular(page, lang);
  
    const items = res
      .filter((m: Movie) => m.title && m.posterUrl)
      .slice(0, q.pageSize ?? 20);
  
    await this.attachStatuses(items, uid);
  
    return {
      items,
      page,
      pageSize: items.length,
      total: 99999,
      hasMore: true,
    };
  }
  

  async findOne(id: string, uid?: string, lang?: string): Promise<Movie> {
    if (isUUID(id)) {
      const db = await this.movieRepo.findOne({ where: { id } });
      if (db) return this.attachStatus(db, uid);
    }
    const bySlug = await this.movieRepo.findOne({ where: { slug: id } });
    if (bySlug) return this.attachStatus(bySlug, uid);

    // 2 - TMDB via ID
    if (/^\d+$/.test(id)) {
      const info = await this.tmdb<any>(`/movie/${id}`, {
        language: this.lang(lang),
        append_to_response: 'external_ids',
      });
      if (!info) throw new NotFoundException('Movie not found');

      const movie = {
        ...this.item(info),
        imdbId: info.external_ids?.imdb_id ?? undefined,
        synopsis: info.overview,
      } as Movie;

      // ⬇️ wait for subtitles and attach languages
      await this.subs.prefetch(movie, lang);

      return this.attachStatus(movie, uid);
    }

    throw new NotFoundException('Movie not found');
  }


  async serveSubtitle(id: string, lang: string, res: Response) {
    const movie = await this.findOne(id);
    const file = await this.subs.getSubtitleFile(movie, lang);
    if (!file) throw new NotFoundException('No subtitles');
    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
    return res.sendFile(file);
  }

  async stream(id: string, res: Response, range?: string, lang?: string) {
    const movie = await this.findOne(id, undefined, lang);
    return this.streamSvc.stream(movie, res, range, lang);
  }

  private async attachStatuses(m: Movie[], uid?: string) {
    if (!uid) return m;
    const ids = m.filter(x => isUUID(x.id)).map(x => x.id);
    if (!ids.length) return m;
    const rows = await this.statRepo.find({ where: { userId: uid, movieId: In(ids) } });
    const map = new Map(rows.map(x => [x.movieId, x]));
    m.forEach(x => (x as any).userStatus = map.get(x.id));
    return m;
  }

  private async attachStatus(m: Movie, uid?: string) {
    await this.attachStatuses([m], uid);
    return m;
  }
}
