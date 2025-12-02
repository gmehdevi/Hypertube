import axios from 'axios';
import type { Movie } from './entities/movie.entity';

const ADVANCED_SEARCH_URL = 'https://archive.org/advancedsearch.php';
const METADATA_URL = 'https://archive.org/metadata';
const DOC_FIELDS = ['identifier', 'title', 'year', 'description', 'language', 'downloads', 'collection', 'mediatype'];
const ID_PREFIX = 'ia:';

export interface ArchiveDoc {
  identifier: string;
  title?: string | string[];
  year?: string | number;
  description?: string | string[];
  language?: string | string[];
  downloads?: number;
  collection?: string | string[];
  mediatype?: string;
}

export interface ArchiveQueryOptions {
  page: number;
  rows: number;
  collections?: string[];
}

export interface ArchiveSearchOptions extends ArchiveQueryOptions {
  query: string;
}

export interface ArchiveFile {
  name?: string;
  size?: string;
  format?: string;
}

export function isArchiveMovieId(id: string): boolean {
  return typeof id === 'string' && id.startsWith(ID_PREFIX);
}

export function archiveIdentifierFromId(id: string): string {
  return isArchiveMovieId(id) ? id.slice(ID_PREFIX.length) : id;
}

export function archiveMovieId(identifier: string): string {
  return `${ID_PREFIX}${identifier}`;
}

export async function popularArchiveDocs(opts: ArchiveQueryOptions): Promise<ArchiveDoc[]> {
  const q = buildQuery(undefined, opts.collections);
  return runArchiveQuery(q, opts);
}

export async function searchArchiveDocs(opts: ArchiveSearchOptions): Promise<ArchiveDoc[]> {
  const q = buildQuery(opts.query, opts.collections);
  return runArchiveQuery(q, opts);
}

export function archiveDocToMovie(doc: ArchiveDoc): Movie {
  const identifier = doc.identifier;
  const title = normalizeText(doc.title) || identifier;
  const synopsis = normalizeText(doc.description);
  const languages = toArray(doc.language);
  const movie = {
    id: archiveMovieId(identifier),
    slug: archiveMovieId(identifier),
    title,
    synopsis,
    year: doc.year ? Number(doc.year) : undefined,
    languages,
    sources: [
      {
        source: 'internet-archive',
        id: identifier,
        url: `https://archive.org/details/${identifier}`,
      },
    ],
    posterUrl: archivePoster(identifier),
    subtitleLanguages: [],
    commentCount: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
  } as Movie;
  applyArchiveMetadata(movie, identifier, {
    downloads: doc.downloads,
    collections: doc.collection,
    mediatype: doc.mediatype,
    languages,
  });
  return movie;
}

export async function fetchArchiveMovie(identifier: string): Promise<Movie | null> {
  try {
    const { data } = await axios.get(`${METADATA_URL}/${identifier}`);
    if (!data?.metadata) return null;
    return metadataToMovie(identifier, data);
  } catch {
    return null;
  }
}

export async function fetchArchiveFiles(identifier: string): Promise<ArchiveFile[] | null> {
  try {
    const { data } = await axios.get(`${METADATA_URL}/${identifier}`);
    return data?.files || null;
  } catch {
    return null;
  }
}

function metadataToMovie(identifier: string, payload: any): Movie {
  const meta = payload?.metadata || {};
  const description = normalizeText(meta.description);
  const languages = toArray(meta.language);
  const subjects = toArray(meta.subject);
  const movie = {
    id: archiveMovieId(identifier),
    slug: archiveMovieId(identifier),
    title: normalizeText(meta.title) || identifier,
    synopsis: description,
    year: meta.year ? Number(meta.year) : undefined,
    languages,
    genres: subjects,
    runtimeMinutes: meta.runtime ? Number(meta.runtime) : undefined,
    sources: [
      {
        source: 'internet-archive',
        id: identifier,
        url: `https://archive.org/details/${identifier}`,
      },
    ],
    posterUrl: archivePoster(identifier),
    subtitleLanguages: [],
    commentCount: 0,
    createdAt: payload?.created ? new Date(payload.created * 1000) : new Date(),
    updatedAt: payload?.item_last_updated ? new Date(payload.item_last_updated * 1000) : new Date(),
  } as Movie;
  applyArchiveMetadata(movie, identifier, {
    downloads: typeof meta.downloads === 'number' ? meta.downloads : undefined,
    collections: meta.collection,
    mediatype: meta.mediatype,
    languages,
  });
  return movie;
}

function buildQuery(term?: string, collections?: string[]) {
  const parts = ['mediatype:(movies)'];
  if (term) {
    parts.push(`title:("${escapeTerm(term)}")`);
  }
  if (collections && collections.length) {
    const col = collections.map((c) => `"${escapeTerm(c)}"`).join(' OR ');
    parts.push(`collection:(${col})`);
  }
  return parts.join(' AND ');
}

async function runArchiveQuery(q: string, opts: ArchiveQueryOptions): Promise<ArchiveDoc[]> {
  try {
    const { data } = await axios.get(ADVANCED_SEARCH_URL, {
      params: {
        q,
        rows: opts.rows,
        page: opts.page,
        output: 'json',
        'fl[]': DOC_FIELDS,
        'sort[]': 'downloads desc',
      },
    });
    return (data?.response?.docs || []) as ArchiveDoc[];
  } catch {
    return [];
  }
}

function escapeTerm(value: string): string {
  return value.replace(/["\\]/g, '');
}

function normalizeText(value: unknown): string | undefined {
  if (Array.isArray(value)) {
    return value.map((v) => String(v)).join(' ');
  }
  if (typeof value === 'string') return value;
  if (value == null) return undefined;
  return String(value);
}

function toArray(value: unknown): string[] {
  if (!value) return [];
  if (Array.isArray(value)) return value.map((item) => String(item));
  return [String(value)];
}

function archivePoster(identifier: string) {
  return `https://archive.org/services/img/${identifier}`;
}

function applyArchiveMetadata(
  movie: Movie,
  identifier: string,
  extras: { downloads?: number; collections?: unknown; mediatype?: string; languages?: string[] },
) {
  const collections = toArray(extras.collections);
  (movie as any).archiveMetadata = {
    identifier,
    downloads: typeof extras.downloads === 'number' ? extras.downloads : undefined,
    collections: collections.length ? collections : undefined,
    mediatype: extras.mediatype,
    languages: extras.languages && extras.languages.length ? extras.languages : undefined,
  };
  (movie as any).sourceHints = Array.from(
    new Set([...(Array.isArray((movie as any).sourceHints) ? (movie as any).sourceHints : []), 'internet-archive']),
  );
}
