import * as fs from 'fs';
import type { Movie } from '../movies/entities/movie.entity';
import type { SubtitleTrack } from '@hypertube/shared/types';

export type SubtitleSource = 'internet-archive' | 'opensubtitles';

export interface EncodedTrackPayload {
  movieId: string;
  lang: string;
  detail?: string | null;
  extra?: any;
}

export function encodeTrackId(
  source: SubtitleSource,
  payload: EncodedTrackPayload,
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

export function decodeTrackId(trackId: string): {
  source: SubtitleSource;
  movieId: string;
  lang: string;
  detail: string | null;
  extra: any;
} | null {
  try {
    const json = Buffer.from(trackId, 'base64url').toString('utf8');
    const obj = JSON.parse(json);
    if (!obj || typeof obj !== 'object') return null;
    const source = obj.s as SubtitleSource;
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

export function buildPreferredLangs(preferred?: string): string[] {
  const codes = new Set<string>();
  if (preferred) {
    const lower = preferred.toLowerCase();
    codes.add(lower);
    codes.add(lower.split('-')[0]); // 'fr-FR' -> 'fr'
  }
  codes.add('en');
  return Array.from(codes);
}

export function srtToVtt(content: string): string {
  const converted = content
    .split(/\r?\n/)
    .map((line) =>
      line.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2'),
    )
    .join('\n');
  return `WEBVTT\n\n${converted}`;
}

export async function pathExists(p: string): Promise<boolean> {
  try {
    await fs.promises.access(p, fs.constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

export function buildSubtitleSearchTitle(movie: Movie): string | null {
  const candidates: string[] = [];
  if (movie.originalTitle && movie.originalTitle.trim()) {
    candidates.push(movie.originalTitle.trim());
  }
  if (movie.title && movie.title.trim()) {
    candidates.push(movie.title.trim());
  }
  let title = candidates[0];
  if (!title) return null;

  title = title.replace(/\([^)]*\)/g, ' ');
  title = title.replace(/\[[^\]]*\]/g, ' ');
  title = title.split(/[-:–|]/)[0];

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

  const MAX_WORDS = 6;
  if (words.length > MAX_WORDS) {
    words = words.slice(0, MAX_WORDS);
  }

  const cleaned = words.join(' ').trim();
  return cleaned || null;
}

export function isLikelySameMovie(
  attrs: any,
  movie: Movie,
): boolean {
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
  const overlap = movieWords.filter((w) =>
    haystack.includes(` ${w} `),
  );

  if (!overlap.length) {
    return false;
  }

  const featureYear = Number(feature.year ?? attrs?.year);
  if (
    movie.year &&
    Number.isFinite(movie.year) &&
    Number.isFinite(featureYear)
  ) {
    if (Math.abs(featureYear - movie.year) > 1) {
      return false;
    }
  }

  return true;
}

