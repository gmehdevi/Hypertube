// src/subtitles/subtitles.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import * as fs from 'fs';
import * as path from 'path';
import { Movie } from '../movies/entities/movie.entity';

@Injectable()
export class SubtitlesService {
  private readonly logger = new Logger(SubtitlesService.name);
  private readonly apiBase = 'https://api.opensubtitles.com/api/v1';

  private readonly apiKey?: string;
  private readonly username?: string;
  private readonly password?: string;
  private readonly moviesPath: string;
  private readonly userAgent: string;

  /** JWT returned by /login */
  private token?: string;

  /** simple guard to avoid spamming /login */
  private loginInFlight = false;

  constructor(private readonly config: ConfigService) {
    this.apiKey = this.config.get<string>('OPEN_SUBTITLES_API_KEY');
    this.username = this.config.get<string>('OPEN_SUBTITLES_USERNAME');
    this.password = this.config.get<string>('OPEN_SUBTITLES_PASSWORD');

    this.moviesPath = this.config.get<string>('MOVIES_PATH', '/var/movies');
    this.userAgent = `Hypertube v${this.config.get<string>('npm_package_version', '0.1.0')}`;

    if (!this.apiKey) {
      this.logger.warn('OPEN_SUBTITLES_API_KEY not set – subtitles disabled');
    }
  }

  // ───────────────────────────────────────────────
  // Helpers
  // ───────────────────────────────────────────────

  /** tt1234567 -> 1234567 */
  private normalizeImdbId(imdbId?: string): string | undefined {
    if (!imdbId) return undefined;
    const trimmed = imdbId.replace(/^tt/i, '').replace(/^0+/, '');
    return trimmed || undefined;
  }

  /** "fr-FR" -> "fr" etc. */
  private mapLang(lang?: string): string | undefined {
    if (!lang) return undefined;
    const lower = lang.toLowerCase();
    return lower.split('-')[0];
  }

  /** minimal SRT → VTT converter */
  private srtToVtt(content: string): string {
    const lines = content.split(/\r?\n/);
    const converted = lines
      .map((line) => line.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2'))
      .join('\n');
    return `WEBVTT\n\n${converted}`;
  }

  private async fileExists(filePath: string): Promise<boolean> {
    try {
      await fs.promises.access(filePath, fs.constants.R_OK);
      return true;
    } catch {
      return false;
    }
  }

  // ───────────────────────────────────────────────
  // Auth: /login -> token
  // ───────────────────────────────────────────────

  private async ensureToken(): Promise<string | undefined> {
    if (!this.apiKey) return undefined;
    if (this.token) return this.token;

    if (!this.username || !this.password) {
      this.logger.warn(
        'OPEN_SUBTITLES_USERNAME / OPEN_SUBTITLES_PASSWORD not set – cannot login to OpenSubtitles API',
      );
      return undefined;
    }

    // avoid hitting 429 by spamming /login
    if (this.loginInFlight) {
      // crude: wait a bit and reuse token if it got set
      await new Promise((r) => setTimeout(r, 300));
      if (this.token) return this.token;
    }

    this.loginInFlight = true;
    try {
      this.logger.log('OpenSubtitles: logging in…');
      const res = await axios.post(
        `${this.apiBase}/login`,
        { username: this.username, password: this.password },
        {
          headers: {
            'Api-Key': this.apiKey,
            'User-Agent': this.userAgent,
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
        },
      );

      const token = res.data?.token;
      if (!token) {
        this.logger.warn('OpenSubtitles login succeeded but no token in response');
        return undefined;
      }

      this.token = token;
      this.logger.log('OpenSubtitles login successful');
      return token;
    } catch (err) {
      const status = (err as any)?.response?.status;
      const msg =
        (err as any)?.response?.data?.message ||
        (err as any)?.response?.data?.error ||
        (err as Error).message;
      this.logger.warn(`OpenSubtitles login failed (${status ?? 'no-status'}): ${msg}`);
      return undefined;
    } finally {
      this.loginInFlight = false;
    }
  }

  // ───────────────────────────────────────────────
  // /subtitles search
  // ───────────────────────────────────────────────

  private async searchSubtitles(movie: Movie, lang?: string) {
    if (!this.apiKey) return null;
    const token = await this.ensureToken();
    if (!token) return null;

    const imdbNumeric = this.normalizeImdbId(movie.imdbId);
    const tmdbId = movie.sources?.find((s) => s.source === 'tmdb')?.id;
    const languages = this.mapLang(lang);

    const baseParams: any = {
      order_by: 'download_count',
      order_direction: 'desc',
      page: 1,
      ai_translated: 'include',
      // type: 'movie', // NOTE: leave default ("all") to not over-filter
    };

    if (imdbNumeric) baseParams.imdb_id = imdbNumeric;
    else if (tmdbId && /^\d+$/.test(String(tmdbId))) baseParams.tmdb_id = Number(tmdbId);
    else if (movie.title) baseParams.query = movie.title;

    const tryOnce = async (withLang: boolean) => {
      const params = { ...baseParams };
      if (withLang && languages) params.languages = languages;

      this.logger.log(
        `OpenSubtitles search for "${movie.title}" (id=${movie.id}) ` +
          `params=${JSON.stringify(params)}`,
      );

      const res = await axios.get(`${this.apiBase}/subtitles`, {
        headers: {
          'Api-Key': this.apiKey!,
          Authorization: `Bearer ${token}`,
          'User-Agent': this.userAgent,
          Accept: 'application/json',
        },
        params,
      });

      const total = res.data?.total_count;
      const list = res.data?.data;
      this.logger.log(
        `OpenSubtitles search result: total_count=${total ?? 'n/a'} for "${movie.title}"` +
          (withLang && languages ? ` (lang=${languages})` : ''),
      );

      if (!Array.isArray(list) || !list.length) return null;
      return list[0];
    };

    try {
      // first: with language filter if we have one
      let best = await tryOnce(true);
      if (!best && !languages) {
        // no lang, no result – nothing more we can try
        return null;
      }

      // if no result with language constraint, try again without language
      if (!best) {
        this.logger.log(
          `OpenSubtitles: no results for "${movie.title}" with languages=${languages}; retrying with ANY language`,
        );
        best = await tryOnce(false);
      }

      return best;
    } catch (err) {
      const status = (err as any)?.response?.status;
      const msg =
        (err as any)?.response?.data?.message ||
        (err as any)?.response?.data?.error ||
        (err as Error).message;
      this.logger.warn(
        `OpenSubtitles search failed for "${movie.title}" (${status ?? 'no-status'}): ${msg}`,
      );
      return null;
    }
  }

  // ───────────────────────────────────────────────
  // /download -> get actual .srt and convert
  // ───────────────────────────────────────────────

  private async downloadSubtitleFile(fileId: number, targetPath: string): Promise<string | null> {
    if (!this.apiKey) return null;
    const token = await this.ensureToken();
    if (!token) return null;

    try {
      this.logger.log(`OpenSubtitles /download for file_id=${fileId}`);
      const res = await axios.post(
        `${this.apiBase}/download`,
        { file_id: fileId, sub_format: 'srt' },
        {
          headers: {
            'Api-Key': this.apiKey!,
            Authorization: `Bearer ${token}`,
            'User-Agent': this.userAgent,
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
        },
      );

      const link: string | undefined = res.data?.link;
      if (!link) {
        this.logger.warn('OpenSubtitles /download returned no link');
        return null;
      }

      this.logger.log(`OpenSubtitles downloading subtitle from ${link.slice(0, 80)}…`);

      const fileRes = await axios.get(link, { responseType: 'text' });
      let content: string = fileRes.data;

      // Guard: if we accidentally get HTML (what you pasted earlier), bail
      if (/<!DOCTYPE html>/i.test(content) || /<html[\s>]/i.test(content)) {
        this.logger.warn('OpenSubtitles download returned HTML, not subtitle file – aborting');
        return null;
      }

      const vtt = this.srtToVtt(content);
      await fs.promises.mkdir(path.dirname(targetPath), { recursive: true });
      await fs.promises.writeFile(targetPath, vtt, 'utf8');

      this.logger.log(`Subtitle saved to ${targetPath}`);
      return targetPath;
    } catch (err) {
      const status = (err as any)?.response?.status;
      const msg =
        (err as any)?.response?.data?.message ||
        (err as any)?.response?.data?.error ||
        (err as Error).message;
      this.logger.warn(
        `OpenSubtitles download failed for file_id=${fileId} (${status ?? 'no-status'}): ${msg}`,
      );
      return null;
    }
  }

  // ───────────────────────────────────────────────
  // Public API used by MoviesService
  // ───────────────────────────────────────────────

  /**
   * Get (and cache) subtitles for given movie + language.
   * Returns absolute path to the .vtt file or null.
   */
  async getSubtitleFile(movie: Movie, lang: string): Promise<string | null> {
    const langCode = this.mapLang(lang) ?? 'en';
    const targetPath = path.join(this.moviesPath, `${movie.id}.${langCode}.vtt`);

    if (await this.fileExists(targetPath)) {
      this.logger.log(`Subtitle cache hit: ${targetPath}`);
      return targetPath;
    }

    this.logger.log(
      `Subtitle cache miss for movie=${movie.id} title="${movie.title}" lang=${langCode}`,
    );

    const best = await this.searchSubtitles(movie, langCode);
    if (!best) {
      this.logger.warn(
        `OpenSubtitles: no subtitles found for movie=${movie.id} title="${movie.title}"`,
      );
      return null;
    }

    const fileId = best.attributes?.files?.[0]?.file_id;
    if (!fileId) {
      this.logger.warn('OpenSubtitles result has no file_id, cannot download');
      return null;
    }

    return this.downloadSubtitleFile(Number(fileId), targetPath);
  }

  /**
   * Best-effort background prefetch: preferred language first, then English.
   */
  async prefetch(movie: Movie, preferredLang?: string) {
    const langs: string[] = [];
    const main = this.mapLang(preferredLang);
    if (main) langs.push(main);
    if (!langs.includes('en')) langs.push('en');

    this.logger.log(
      `Prefetch subtitles for ${movie.id}: [${langs.join(', ')}] (pref=${preferredLang || 'n/a'})`,
    );

    for (const l of langs) {
      try {
        await this.getSubtitleFile(movie, l);
      } catch (err) {
        this.logger.debug(
          `Prefetch subtitle failed for ${movie.id}/${l}: ${(err as Error).message}`,
        );
      }
    }
  }
}
