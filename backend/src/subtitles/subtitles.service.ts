import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import * as fs from 'fs';
import * as path from 'path';
import { Movie } from '../movies/entities/movie.entity';
import type { SubtitleTrack } from '@hypertube/shared/types';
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

  private encodeTrackId(
    source: 'internet-archive' | 'opensubtitles',
    payload: { movieId: string; lang: string; detail?: string | null; extra?: any },
  ): string {
    const data = {
      s: source,
      m: payload.movieId,
      l: payload.lang,
      d: payload.detail || null,
      e: payload.extra ?? null,
    };
    const json = JSON.stringify(data);
    const base = Buffer.from(json, 'utf8').toString('base64url');
    return base;
  }

  decodeTrackId(trackId: string): {
    source: 'internet-archive' | 'opensubtitles';
    movieId: string;
    lang: string;
    detail: string | null;
    extra: any;
  } | null {
    try {
      const json = Buffer.from(trackId, 'base64url').toString('utf8');
      const obj = JSON.parse(json);
      if (!obj || typeof obj !== 'object') return null;
      const source = obj.s;
      if (source !== 'internet-archive' && source !== 'opensubtitles') {
        return null;
      }
      return {
        source,
        movieId: String(obj.m ?? ''),
        lang: String(obj.l ?? '').toLowerCase() || 'en',
        detail: obj.d ?? null,
        extra: obj.e ?? null,
      };
    } catch {
      return null;
    }
  }

  async listTracksForMovie(movie: Movie, preferredLang?: string): Promise<SubtitleTrack[]> {
    const langs = this.buildPreferredLangs(preferredLang);
    const tracks: SubtitleTrack[] = [];

    for (const lang of langs) {
      const langCode = lang.toLowerCase();

      const archiveTracks = await this.listArchiveTracks(movie, langCode);
      archiveTracks.forEach((t) => tracks.push(t));

      const osTracks = await this.listOpenSubtitlesTracks(movie, langCode);
      osTracks.forEach((t) => tracks.push(t));
    }

    // If no language-specific subtitles were found at all (neither from
    // Internet Archive nor OpenSubtitles), fall back to listing any
    // archive subtitle files we can find, regardless of language. This
    // ensures IA-provided subtitles remain visible even when file names
    // do not follow a strict language suffix convention.
    if (!tracks.length) {
      const archiveAnyLang = await this.listArchiveTracksAnyLang(movie);
      archiveAnyLang.forEach((t) => tracks.push(t));
    }

    const unique = new Map<string, SubtitleTrack>();
    tracks.forEach((track) => {
      if (!unique.has(track.id)) {
        unique.set(track.id, track);
      }
    });

    return Array.from(unique.values());
  }

  async getTrackFile(movie: Movie, trackId: string): Promise<string | null> {
    const decoded = this.decodeTrackId(trackId);
    if (!decoded) return null;
    const lang = decoded.lang;

    if (decoded.source === 'internet-archive') {
      const extra = decoded.extra || {};
      const identifier = extra.identifier as string | undefined;
      const name = extra.name as string | undefined;
      if (!identifier || !name) return null;

      const baseName = path.basename(name, path.extname(name));
      const targetPath = path.join(this.moviesPath, `${baseName}.${lang}.vtt`);

      await fs.promises.mkdir(path.dirname(targetPath), { recursive: true }).catch(() => {});
      if (await this.exists(targetPath)) {
        return targetPath;
      }

      const url = `https://archive.org/download/${identifier}/${name}`;
      try {
        const res = await axios.get(url, { responseType: 'text' });
        const ext = path.extname(name).toLowerCase();
        const vtt = ext === '.srt' ? this.srtToVtt(res.data) : res.data;
        await fs.promises.writeFile(targetPath, vtt, 'utf8');
        return targetPath;
      } catch {
        return null;
      }
    }

    if (decoded.source === 'opensubtitles') {
      const extra = decoded.extra || {};
      const fileId = extra.fileId as number | undefined;
      if (!fileId || !this.apiKey) return null;

      const targetPath = path.join(
        this.moviesPath,
        `${movie.id}.${lang}.${fileId}.vtt`,
      );

      await fs.promises.mkdir(path.dirname(targetPath), { recursive: true }).catch(() => {});
      if (await this.exists(targetPath)) {
        return targetPath;
      }

      try {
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
      } catch {
        return null;
      }
    }

    return null;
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

  private async listArchiveTracks(
    movie: Movie,
    langCode: string,
  ): Promise<SubtitleTrack[]> {
    const source = movie.sources?.find((s) => s.source === 'internet-archive' && s.id);
    const identifier = source?.id
      ? String(source.id)
      : isArchiveMovieId(movie.id)
      ? archiveIdentifierFromId(movie.id)
      : null;
    if (!identifier) return [];

    let files: ArchiveFile[] | null = null;
    try {
      files = await fetchArchiveFiles(identifier);
    } catch {
      return [];
    }
    if (!files?.length) return [];

    const normalized = langCode.split('-')[0];
    const subtitleFiles = files.filter((file) =>
      /\.(srt|vtt)$/i.test(file.name || ''),
    );
    if (!subtitleFiles.length) return [];

    const tracks: SubtitleTrack[] = [];
    subtitleFiles.forEach((file) => {
      const name = file.name || '';
      const lowered = name.toLowerCase();
      const matchesLang =
        lowered.includes(`.${normalized}.`) ||
        lowered.includes(`_${normalized}.`) ||
        lowered.endsWith(`.${normalized}.srt`) ||
        lowered.endsWith(`.${normalized}.vtt`);
      if (!matchesLang) return;

      const id = this.encodeTrackId('internet-archive', {
        movieId: movie.id,
        lang: langCode,
        detail: name,
        extra: { identifier, name },
      });

      const labelBase =
        langCode === 'en'
          ? 'English'
          : langCode === 'fr'
          ? 'Français'
          : langCode.toUpperCase();

      const trimmed =
        name.length > 80 ? `${name.slice(0, 77)}…` : name;

      tracks.push({
        id,
        lang: langCode as any,
        source: 'internet-archive',
        label: `${labelBase} (Internet Archive – ${trimmed})`,
      });
    });

    return tracks;
  }

  /**
   * Fallback listing of Internet Archive subtitle files without
   * filtering by language. Used when no language-specific subtitles
   * were discovered, so that users can still pick from the available
   * files exposed by IA.
   */
  private async listArchiveTracksAnyLang(movie: Movie): Promise<SubtitleTrack[]> {
    const source = movie.sources?.find((s) => s.source === 'internet-archive' && s.id);
    const identifier = source?.id
      ? String(source.id)
      : isArchiveMovieId(movie.id)
      ? archiveIdentifierFromId(movie.id)
      : null;
    if (!identifier) return [];

    let files: ArchiveFile[] | null = null;
    try {
      files = await fetchArchiveFiles(identifier);
    } catch {
      return [];
    }
    if (!files?.length) return [];

    const subtitleFiles = files.filter((file) =>
      /\.(srt|vtt)$/i.test(file.name || ''),
    );
    if (!subtitleFiles.length) return [];

    const tracks: SubtitleTrack[] = [];
    subtitleFiles.forEach((file) => {
      const name = file.name || '';
      const lowered = name.toLowerCase();
      // Try to infer a two-letter language code from the filename; fall
      // back to 'en' if we cannot parse anything meaningful.
      let inferredLang = 'en';
      const langMatch = /[._-]([a-z]{2})(?:[._-]|$)/i.exec(lowered);
      if (langMatch && langMatch[1]) {
        inferredLang = langMatch[1].toLowerCase();
      }

      const id = this.encodeTrackId('internet-archive', {
        movieId: movie.id,
        lang: inferredLang,
        detail: name,
        extra: { identifier, name },
      });

      const labelBase =
        inferredLang === 'en'
          ? 'English'
          : inferredLang === 'fr'
          ? 'Français'
          : inferredLang.toUpperCase();

      const trimmed =
        name.length > 80 ? `${name.slice(0, 77)}…` : name;

      tracks.push({
        id,
        lang: inferredLang as any,
        source: 'internet-archive',
        label: `${labelBase} (Internet Archive – ${trimmed})`,
      });
    });

    return tracks;
  }

  private async listOpenSubtitlesTracks(
    movie: Movie,
    langCode: string,
  ): Promise<SubtitleTrack[]> {
    if (!this.apiKey) return [];
    const language = langCode.toLowerCase();
    const headers = {
      'Api-Key': this.apiKey,
      'User-Agent': 'Hypertube backend',
      Accept: 'application/json',
    } as const;

    // Prefer a precise lookup by IMDb id when available (typical TMDb
    // flow). For Internet Archive–only movies that do not have an
    // IMDb id, fall back to title/year search so that users can still
    // benefit from OpenSubtitles even when IA metadata is all we have.
    const params: Record<string, any> = {
      languages: language,
      order_by: 'download_count',
      order_direction: 'desc',
      type: 'movie',
      page: 1,
    };

    let hasLookupKey = false;

    if (movie.imdbId) {
      const imdbNumeric = movie.imdbId.replace(/^tt/i, '').replace(/^0+/, '');
      const imdbIdNum = Number(imdbNumeric);
      if (imdbNumeric && Number.isFinite(imdbIdNum)) {
        params.imdb_id = imdbIdNum;
        hasLookupKey = true;
      }
    }

    if (!hasLookupKey) {
      const title = this.buildSubtitleSearchTitle(movie);
      if (!title) return [];
      params.query = title;
      if (movie.year && Number.isFinite(movie.year)) {
        params.year = movie.year;
      }
    } else if (movie.year && Number.isFinite(movie.year)) {
      params.year = movie.year;
    }

    try {
      const res = await axios.get('https://api.opensubtitles.com/api/v1/subtitles', {
        headers,
        params,
      });

      let data = res.data?.data;
      if (!Array.isArray(data) || !data.length) return [];

      // When we had to fall back to a loose title/year query (no IMDb
      // id available, typical for pure Internet Archive movies), the
      // OpenSubtitles API may return subtitles for different movies
      // that only loosely match the text query. Apply additional
      // filtering against the returned feature metadata so that we
      // only keep entries that look like the same movie (title/words
      // overlap and year is close).
      if (!hasLookupKey) {
        data = data.filter((sub: any) =>
          this.isLikelySameMovie(sub?.attributes || {}, movie),
        );
        if (!data.length) return [];
      }

      const tracks: SubtitleTrack[] = [];
      const maxEntries = 5;

      for (const sub of data.slice(0, maxEntries)) {
        const attrs = sub?.attributes || {};
        const files = Array.isArray(attrs.files) ? attrs.files : [];
        const release =
          attrs.release ||
          attrs.feature_details ||
          '';

        files.forEach((file: any) => {
          const fileId = file?.file_id;
          if (!fileId) return;

          const name: string =
            file?.file_name ||
            release ||
            `file_${fileId}`;

          const id = this.encodeTrackId('opensubtitles', {
            movieId: movie.id,
            lang: langCode,
            detail: name,
            extra: { fileId },
          });

          const labelBase =
            langCode === 'en'
              ? 'English'
              : langCode === 'fr'
              ? 'Français'
              : langCode.toUpperCase();

          const trimmed =
            name.length > 80 ? `${name.slice(0, 77)}…` : name;

          tracks.push({
            id,
            lang: langCode as any,
            source: 'opensubtitles',
            label: `${labelBase} (OpenSubtitles – ${trimmed})`,
          });
        });
      }

      return tracks;
    } catch {
      return [];
    }
  }

  /**
   * Build a cleaner, subtitle‑oriented search title from the movie
   * metadata. Internet Archive titles are often very verbose
   * (containing actor lists, language notes, encodes, etc.), which
   * performs poorly with OpenSubtitles' text search. This helper
   * strips common noise and limits the number of words so that the
   * query focuses on the actual movie name.
   */
  private buildSubtitleSearchTitle(movie: Movie): string | null {
    const candidates: string[] = [];
    if (movie.originalTitle && movie.originalTitle.trim()) {
      candidates.push(movie.originalTitle.trim());
    }
    if (movie.title && movie.title.trim()) {
      candidates.push(movie.title.trim());
    }
    let title = candidates[0];
    if (!title) return null;

    // Drop bracketed annotations such as years or extra notes.
    title = title.replace(/\([^)]*\)/g, ' ');
    title = title.replace(/\[[^\]]*\]/g, ' ');

    // Keep only the first segment before common separators.
    title = title.split(/[-:–|]/)[0];

    // Remove obvious encode / quality / language noise tokens.
    const blacklist = [
      'legendado',
      'subtitulado',
      'subtitles',
      'dubbed',
      'dublado',
      'dual audio',
      'hdrip',
      'webrip',
      'bdrip',
      'dvdrip',
      'web-dl',
      'webdl',
      'hdtv',
      'x264',
      'x265',
      'hevc',
      '10bit',
      '10bits',
      '720p',
      '1080p',
      '2160p',
      '4k',
      'bluray',
      'blu-ray',
      'brrip',
      'cam',
      'ts',
    ];

    let words = title
      .replace(/[_\.]+/g, ' ')
      .split(/\s+/)
      .filter(Boolean);

    words = words.filter((w) => {
      const lower = w.toLowerCase();
      if (/\d{3,}/.test(lower)) return false;
      return !blacklist.some((b) => lower.includes(b));
    });

    if (words.length === 0) return null;

    // Limit to a reasonable number of leading words to avoid overly
    // specific actor lists or descriptions.
    const MAX_WORDS = 6;
    if (words.length > MAX_WORDS) {
      words = words.slice(0, MAX_WORDS);
    }

    const cleaned = words.join(' ').trim();
    return cleaned || null;
  }

  /**
   * Heuristic check to determine whether an OpenSubtitles "feature"
   * (movie) description likely refers to the same movie as our local
   * Movie object. This is mainly used for Internet Archive–only titles
   * where we have to use a loose text query instead of a stable IMDb
   * identifier, and helps avoid obviously unrelated subtitle
   * suggestions.
   */
  private isLikelySameMovie(attrs: any, movie: Movie): boolean {
    if (!movie?.title) return true;

    const feature = attrs?.feature_details || {};
    const candidateTitleRaw =
      feature.title ||
      attrs?.title ||
      attrs?.original_title ||
      attrs?.feature_title ||
      attrs?.release ||
      '';

    const normalize = (value: string) =>
      value
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();

    const movieTitle = normalize(String(movie.title));
    const candidateTitle = normalize(String(candidateTitleRaw));

    if (!movieTitle || !candidateTitle) {
      return true;
    }

    const movieWords = movieTitle
      .split(' ')
      .filter((w) => w.length >= 4);
    if (!movieWords.length) {
      return true;
    }

    const haystack = ` ${candidateTitle} `;
    const overlap = movieWords.filter((w) => haystack.includes(` ${w} `));

    if (!overlap.length) {
      return false;
    }

    const featureYear = Number(feature.year ?? attrs?.year);
    if (movie.year && Number.isFinite(movie.year) && Number.isFinite(featureYear)) {
      if (Math.abs(featureYear - movie.year) > 1) {
        return false;
      }
    }

    return true;
  }

}
