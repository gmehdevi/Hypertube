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
  private readonly moviesPath: string;
  private readonly apiKey?: string;
  private readonly username?: string;
  private readonly password?: string;

  constructor(private readonly config: ConfigService) {
    this.moviesPath = this.config.get<string>('MOVIES_PATH', '/var/movies');
    this.apiKey = this.config.get<string>('OPEN_SUBTITLES_API_KEY');
    this.username = this.config.get<string>('OPEN_SUBTITLES_USERNAME');
    this.password = this.config.get<string>('OPEN_SUBTITLES_PASSWORD');
  }

  async prefetch(movie: Movie, preferredLang?: string, fileName?: string): Promise<void> {
    await this.prefetchForMovie(movie, preferredLang, fileName);
  }

  async prefetchForMovie(
    movie: Movie,
    preferredLang?: string,
    fileName?: string,
  ): Promise<string[]> {
    const langs = this.buildPreferredLangs(preferredLang);
    this.logger.log(
      `Prefetch subtitles for ${movie.id}: [${langs.join(', ')}] (pref=${preferredLang || 'n/a'})`,
    );
    const success: string[] = [];
    for (const lang of langs) {
      try {
        const file = await this.ensureSubtitleForFile(movie, lang, fileName);
        if (file) {
          success.push(lang.toLowerCase());
        }
      } catch (err) {
        this.logger.debug(
          `Prefetch subtitle failed for movie=${movie.id} lang=${lang}: ${err}`,
        );
      }
    }
    (movie as any).subtitleLanguages = success;
    return success;
  }

  async getBestSubtitleForFile(
    movie: Movie,
    fileName: string,
    preferredLang?: string,
  ): Promise<string | null> {
    const langs = this.buildPreferredLangs(preferredLang);
    for (const lang of langs) {
      const file = await this.ensureSubtitleForFile(movie, lang, fileName);
      if (file) return file;
    }
    return null;
  }


  async getSubtitleFile(movie: Movie, lang: string): Promise<string | null> {
    return this.ensureSubtitleForFile(movie, lang);
  }

  // ─────────────────────────────────────────
  // INTERNAL HELPERS
  // ─────────────────────────────────────────

  private buildPreferredLangs(preferred?: string): string[] {
    const codes = new Set<string>();
    if (preferred) {
      const lower = preferred.toLowerCase();
      codes.add(lower);
      codes.add(lower.split('-')[0]); // 'fr-FR' -> 'fr'
    }
    codes.add('en');
    return Array.from(codes);
  }

  private async ensureSubtitleForFile(
    movie: Movie,
    lang: string,
    fileName?: string,
  ): Promise<string | null> {
    const langCode = lang.toLowerCase();
    const baseName =
      fileName
        ? path.basename(fileName, path.extname(fileName))
        : movie.id.toString();
    const targetPath = path.join(this.moviesPath, `${baseName}.${langCode}.vtt`);

    await fs.promises.mkdir(path.dirname(targetPath), { recursive: true }).catch(() => {});
    if (await this.exists(targetPath)) return targetPath;

    const downloaded = await this.fetchFromOpenSubtitles(movie, langCode, targetPath);
    if (!downloaded) {
      this.logger.warn(
        `Subtitle download failed for movie=${movie.id} lang=${langCode}`,
      );
      return null;
    }
    return downloaded;
  }

  private async fetchFromOpenSubtitles(
    movie: Movie,
    lang: string,
    targetPath: string,
  ): Promise<string | null> {
    if (!this.apiKey || !movie.imdbId) return null;

    // normalise imdb id
    const imdbNumeric = movie.imdbId.replace(/^tt/i, '').replace(/^0+/, '');
    if (!imdbNumeric) return null;

    try {
      const search = await axios.get('https://api.opensubtitles.com/api/v1/subtitles', {
        headers: {
          'Api-Key': this.apiKey,
          'User-Agent': `Hypertube backend`,
          Accept: 'application/json',
        },
        params: {
          imdb_id: imdbNumeric,
          languages: lang,
          order_by: 'download_count',
          order_direction: 'desc',
          page: 1,
          type: 'movie',
        },
      });

      const sub = search.data?.data?.[0];
      const fileId = sub?.attributes?.files?.[0]?.file_id;
      if (!fileId) return null;

      const download = await axios.post(
        'https://api.opensubtitles.com/api/v1/download',
        { file_id: fileId },
        {
          headers: {
            'Api-Key': this.apiKey,
            'User-Agent': `Hypertube backend`,
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
        },
      );

      const link = download.data?.link;
      if (!link) return null;

      const fileRes = await axios.get(link, { responseType: 'text' });
      const vtt = this.srtToVtt(fileRes.data);
      await fs.promises.writeFile(targetPath, vtt, 'utf8');

      return targetPath;
    } catch (err) {
      this.logger.warn(
        `Subtitle download failed for movie=${movie.id} lang=${lang}: ${err}`,
      );
      return null;
    }
  }

  private srtToVtt(content: string): string {
    const converted = content
      .split(/\r?\n/)
      .map((line) => line.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2'))
      .join('\n');
    return `WEBVTT\n\n${converted}`;
  }

  private async exists(p: string) {
    try {
      await fs.promises.access(p, fs.constants.R_OK);
      return true;
    } catch {
      return false;
    }
  }

    async listExistingSubtitlesForMovie(
      movie: Movie,
      fileName?: string,
    ): Promise<string[]> {
      const baseName = fileName
        ? path.basename(fileName, path.extname(fileName))
        : movie.id.toString();
  
      try {
        const files = await fs.promises.readdir(this.moviesPath);
        const langs = new Set<string>();
  
        for (const file of files) {
          if (!file.startsWith(baseName + '.') || !file.endsWith('.vtt')) continue;
  
          const langPart = file.substring(
            baseName.length + 1,
            file.length - '.vtt'.length,
          );
          if (langPart) {
            langs.add(langPart.toLowerCase());
          }
        }
  
        return Array.from(langs);
      } catch (err) {
        this.logger.debug(
          `listExistingSubtitlesForMovie failed for base=${baseName}: ${err}`,
        );
        return [];
      }
    }
  
}
