import type { Movie } from '../movies/entities/movie.entity';
import type { SubtitleTrack } from '@hypertube/shared/types';
import {
  ArchiveFile,
  archiveIdentifierFromId,
  fetchArchiveFiles,
  isArchiveMovieId,
} from '../movies/archive.provider';
import { encodeTrackId } from './subtitles.utils';

export async function listArchiveTracks(
  movie: Movie,
  langCode: string,
): Promise<SubtitleTrack[]> {
  const source = movie.sources?.find(
    (s) => s.source === 'internet-archive' && s.id,
  );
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

    const id = encodeTrackId('internet-archive', {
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
export async function listArchiveTracksAnyLang(
  movie: Movie,
): Promise<SubtitleTrack[]> {
  const source = movie.sources?.find(
    (s) => s.source === 'internet-archive' && s.id,
  );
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
    let inferredLang = 'en';
    const langMatch = /[._-]([a-z]{2})(?:[._-]|$)/i.exec(lowered);
    if (langMatch && langMatch[1]) {
      inferredLang = langMatch[1].toLowerCase();
    }

    const id = encodeTrackId('internet-archive', {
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

