import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import * as fs from 'fs';
import * as path from 'path';
import { Movie } from '../movies/entities/movie.entity';
import {
  ArchiveFile,
  archiveIdentifierFromId,
  fetchArchiveFiles,
  isArchiveMovieId,
} from '../movies/archive.provider';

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

    this.logger.log(
      `ensureSubtitleForFile: movie=${movie.id} lang=${langCode} baseName=${baseName}`,
    );

    const downloadedFromArchive = await this.fetchFromInternetArchive(
      movie,
      langCode,
      targetPath,
    );
    if (downloadedFromArchive) {
      this.logger.log(
        `ensureSubtitleForFile: found subtitles from Internet Archive for movie=${movie.id} lang=${langCode}`,
      );
      return downloadedFromArchive;
    }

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
    if (!this.apiKey) {
      this.logger.log(
        `fetchFromOpenSubtitles: skipped for movie=${movie.id} lang=${lang} (no API key)`,
      );
      return null;
    }
    const language = lang.toLowerCase();
    try {
      const headers = {
        'Api-Key': this.apiKey,
        'User-Agent': 'Hypertube backend',
        Accept: 'application/json',
      } as const;

      const pickFileId = (data: any): number | null => {
        const sub = data?.data?.[0];
        const fileId = sub?.attributes?.files?.[0]?.file_id;
        return fileId || null;
      };

      let fileId: number | null = null;

      if (movie.imdbId) {
        const imdbNumeric = movie.imdbId.replace(/^tt/i, '').replace(/^0+/, '');
        const imdbIdNum = Number(imdbNumeric);
        if (imdbNumeric && Number.isFinite(imdbIdNum)) {
          this.logger.log(
            `fetchFromOpenSubtitles: trying imdb_id=${imdbIdNum} movie=${movie.id} lang=${language}`,
          );
          const byImdb = await axios.get('https://api.opensubtitles.com/api/v1/subtitles', {
            headers,
            params: {
              imdb_id: imdbIdNum,
              languages: language,
              order_by: 'download_count',
              order_direction: 'desc',
              page: 1,
              type: 'movie',
            },
          });
          fileId = pickFileId(byImdb.data);
        }
      }

      if (!fileId && movie.title) {
        const baseTitle = movie.title;
        const candidates = new Set<string>();
        candidates.add(baseTitle);
        const originalTitle = (movie as any).originalTitle as string | undefined;
        if (originalTitle && originalTitle !== baseTitle) {
          candidates.add(originalTitle);
        }

        for (const raw of candidates) {
          const query = raw.toLowerCase().trim();
          if (!query) continue;
          this.logger.log(
            `fetchFromOpenSubtitles: trying title query="${query}" movie=${movie.id} lang=${language}`,
          );
          const params: any = {
            query,
            languages: language,
            order_by: 'download_count',
            order_direction: 'desc',
            page: 1,
            type: 'movie',
          };
          if (movie.year && Number.isFinite(movie.year)) {
            params.year = movie.year;
          }
          const byTitle = await axios.get('https://api.opensubtitles.com/api/v1/subtitles', {
            headers,
            params,
          });
          fileId = pickFileId(byTitle.data);
          if (fileId) break;
        }
      }

      if (!fileId) {
        this.logger.log(
          `fetchFromOpenSubtitles: no matching subtitles found for movie=${movie.id} lang=${language}`,
        );
      }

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

  private async fetchFromInternetArchive(
    movie: Movie,
    lang: string,
    targetPath: string,
  ): Promise<string | null> {
    const source = movie.sources?.find((s) => s.source === 'internet-archive' && s.id);
    const identifier = source?.id
      ? String(source.id)
      : isArchiveMovieId(movie.id)
      ? archiveIdentifierFromId(movie.id)
      : null;
    if (!identifier) return null;

    this.logger.log(
      `fetchFromInternetArchive: movie=${movie.id} lang=${lang} identifier=${identifier}`,
    );

    let files: ArchiveFile[] | null = null;
    try {
      files = await fetchArchiveFiles(identifier);
    } catch (err) {
      this.logger.log(
        `fetchFromInternetArchive: failed to list files for ${identifier}: ${err}`,
      );
      return null;
    }
    if (!files?.length) return null;

    const langCode = lang.toLowerCase();
    const subtitleFiles = files.filter((file) =>
      /\.(srt|vtt)$/i.test(file.name || ''),
    );
    this.logger.log(
      `fetchFromInternetArchive: movie=${movie.id} identifier=${identifier} subtitleCandidates=${subtitleFiles.length}`,
    );
    if (!subtitleFiles.length) return null;

    const best = this.pickBestSubtitleFile(subtitleFiles, langCode);
    if (!best?.name) return null;

    const url = `https://archive.org/download/${identifier}/${best.name}`;
    try {
      const res = await axios.get(url, { responseType: 'text' });
      const ext = path.extname(best.name).toLowerCase();
      const vtt = ext === '.srt' ? this.srtToVtt(res.data) : res.data;
      await fs.promises.writeFile(targetPath, vtt, 'utf8');
      return targetPath;
    } catch (err) {
      this.logger.debug(
        `fetchFromInternetArchive: failed to download subtitle ${best.name} for ${identifier}: ${err}`,
      );
      return null;
    }
  }

  private pickBestSubtitleFile(files: ArchiveFile[], langCode: string): ArchiveFile | null {
    const normalized = langCode.split('-')[0];
    const exact = files.find((file) => {
      const name = (file.name || '').toLowerCase();
      return (
        name.includes(`.${normalized}.`) ||
        name.includes(`_${normalized}.`) ||
        name.endsWith(`.${normalized}.srt`) ||
        name.endsWith(`.${normalized}.vtt`)
      );
    });
    if (exact) return exact;
    return files[0] ?? null;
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

}
