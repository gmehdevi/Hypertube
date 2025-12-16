import axios from 'axios';
import type { Movie } from './entities/movie.entity';

const ADVANCED_SEARCH_URL = 'https://archive.org/advancedsearch.php';
const METADATA_URL = 'https://archive.org/metadata';
const HTTP_TIMEOUT_MS = 8000;
const DOC_FIELDS = [
  'identifier',
  'title',
  'year',
  'description',
  'language',
  'downloads',
  'collection',
  'mediatype',
  'subject',
  'genre',
  'avg_rating',
  'num_reviews',
  'num_favorites',
];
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
   // rating / popularity fields
  subject?: string | string[];
  genre?: string | string[];
  avg_rating?: number;
  num_reviews?: number;
  num_favorites?: number;
}

export interface ArchiveQueryOptions {
  page: number;
  rows: number;
  collections?: string[];
  minYear?: number;
  maxYear?: number;
  genre?: string;
  sortBy?: 'title' | 'year' | 'rating';
  order?: 'ASC' | 'DESC';
  lang?: string;
  // When true, restrict results to items that expose an "Archive
  // BitTorrent" file, ensuring that at least one .torrent is
  // available for the entry. This is primarily used by the torrent
  // discovery layer so that Internet Archive results are always
  // backed by a torrent file instead of only HTTP assets.
  requireTorrent?: boolean;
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
  return runArchiveQuery(undefined, opts);
}

export async function searchArchiveDocs(opts: ArchiveSearchOptions): Promise<ArchiveDoc[]> {
  return runArchiveQuery(opts.query, opts);
}

export function archiveDocToMovie(doc: ArchiveDoc): Movie {
  const identifier = doc.identifier;
  const title = normalizeText(doc.title) || identifier;
  const synopsis = stripHtml(normalizeText(doc.description));
  const languages = toArray(doc.language);
  const subjects = [...new Set([...toArray(doc.subject), ...toArray(doc.genre)])];
  const ratingFromArchive =
    typeof doc.avg_rating === 'number' && Number.isFinite(doc.avg_rating)
      ? Math.max(0, Math.min(5, doc.avg_rating))
      : undefined;
  const movie = {
    id: archiveMovieId(identifier),
    slug: archiveMovieId(identifier),
    title,
    synopsis,
    year: doc.year ? Number(doc.year) : undefined,
    languages,
    genres: subjects.length ? subjects : undefined,
    sources: [
      {
        source: 'internet-archive',
        id: identifier,
        url: `https://archive.org/details/${identifier}`,
      },
    ],
    posterUrl: archivePoster(identifier),
    subtitleLanguages: [],
    rating: typeof ratingFromArchive === 'number' ? ratingFromArchive * 2 : undefined,
    commentCount: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
  } as Movie;
  applyArchiveMetadata(movie, identifier, {
    downloads: doc.downloads,
    collections: doc.collection,
    mediatype: doc.mediatype,
    languages,
    avgRating: ratingFromArchive,
    numReviews: doc.num_reviews,
    numFavorites: doc.num_favorites,
  });
  return movie;
}

export async function fetchArchiveMovie(identifier: string): Promise<Movie | null> {
  try {
    const { data } = await axios.get(`${METADATA_URL}/${identifier}`, {
      timeout: HTTP_TIMEOUT_MS,
    });
    if (!data?.metadata) return null;
    return metadataToMovie(identifier, data);
  } catch {
    return null;
  }
}

export async function fetchArchiveFiles(identifier: string): Promise<ArchiveFile[] | null> {
  try {
    const { data } = await axios.get(`${METADATA_URL}/${identifier}`, {
      timeout: HTTP_TIMEOUT_MS,
    });
    return data?.files || null;
  } catch {
    return null;
  }
}

function metadataToMovie(identifier: string, payload: any): Movie {
  const meta = payload?.metadata || {};
  const description = stripHtml(normalizeText(meta.description));
  const languages = toArray(meta.language);
  const subjects = [...new Set([...toArray(meta.subject), ...toArray(meta.genre)])];
  const rawAvgRating =
    typeof meta.avg_rating === 'number' && Number.isFinite(meta.avg_rating)
      ? meta.avg_rating
      : undefined;
  const ratingFromArchive =
    typeof rawAvgRating === 'number' ? Math.max(0, Math.min(5, rawAvgRating)) : undefined;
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
    rating: typeof ratingFromArchive === 'number' ? ratingFromArchive * 2 : undefined,
    commentCount: 0,
    createdAt: payload?.created ? new Date(payload.created * 1000) : new Date(),
    updatedAt: payload?.item_last_updated ? new Date(payload.item_last_updated * 1000) : new Date(),
  } as Movie;
  applyArchiveMetadata(movie, identifier, {
    downloads: typeof meta.downloads === 'number' ? meta.downloads : undefined,
    collections: meta.collection,
    mediatype: meta.mediatype,
    languages,
    avgRating: ratingFromArchive,
    numReviews: typeof meta.num_reviews === 'number' ? meta.num_reviews : undefined,
    numFavorites: typeof meta.num_favorites === 'number' ? meta.num_favorites : undefined,
  });
  return movie;
}

function buildQuery(term: string | undefined, opts: ArchiveQueryOptions) {
  const parts = ['mediatype:(movies)'];

  if (term) {
    parts.push(`title:("${escapeTerm(term)}")`);
  }

  if (opts.lang) {
    const lc = opts.lang.toLowerCase();
    const short = lc.split('-')[0];
    let clause: string;
    if (short === 'en') {
      clause = '"eng" OR "english"';
    } else if (short === 'fr') {
      clause = '"fre" OR "fra" OR "french"';
    } else {
      clause = `"${escapeTerm(short)}"`;
    }
    parts.push(`language:(${clause})`);
  }

  if (opts.collections && opts.collections.length) {
    const col = opts.collections.map((c) => `"${escapeTerm(c)}"`).join(' OR ');
    parts.push(`collection:(${col})`);
  }

  if (typeof opts.minYear === 'number' || typeof opts.maxYear === 'number') {
    const from = typeof opts.minYear === 'number' ? opts.minYear : 0;
    const to = typeof opts.maxYear === 'number' ? opts.maxYear : 3000;
    parts.push(`year:[${from} TO ${to}]`);
  }

  if (opts.genre) {
    const term = escapeTerm(opts.genre);
    // Match either subject or genre fields for better coverage.
    parts.push(`(subject:("${term}") OR genre:("${term}"))`);
  }

  if (opts.requireTorrent) {
    // Restrict results to items that have an "Archive BitTorrent"
    // derivative, which guarantees that at least one .torrent file
    // exists for the entry.
    parts.push('format:("Archive BitTorrent")');
  }

  return parts.join(' AND ');
}

async function runArchiveQuery(
  term: string | undefined,
  opts: ArchiveQueryOptions,
): Promise<ArchiveDoc[]> {
  try {
    const q = buildQuery(term, opts);

    // By default (when no sortBy is provided), we order Internet
    // Archive results by downloads in descending order to surface the
    // most popular entries first. When an explicit sortBy is set by
    // the caller, we honour the requested field and order.
    let sortField: string;
    let direction: 'asc' | 'desc';

    if (!opts.sortBy) {
      sortField = 'downloads';
      direction = 'desc';
    } else {
      sortField = 'downloads';
      if (opts.sortBy === 'title') {
        sortField = 'titleSorter';
      } else if (opts.sortBy === 'year') {
        sortField = 'year';
      } else if (opts.sortBy === 'rating') {
        sortField = 'avg_rating';
      }
      direction = opts.order?.toUpperCase() === 'DESC' ? 'desc' : 'asc';
    }

    const fetchDocs = async (queryString: string) => {
      const { data } = await axios.get(ADVANCED_SEARCH_URL, {
        params: {
          q: queryString,
          rows: opts.rows,
          page: opts.page,
          output: 'json',
          'fl[]': DOC_FIELDS,
          'sort[]': `${sortField} ${direction}`,
        },
        timeout: HTTP_TIMEOUT_MS,
      });
      return (data?.response?.docs || []) as ArchiveDoc[];
    };

    let docs = await fetchDocs(q);

    // If a language filter was applied but yielded no results, try again
    // without the language clause so that the UI still shows popular IA
    // movies even when language metadata is incomplete.
    if (!docs.length && opts.lang) {
      const { lang, ...rest } = opts;
      const qFallback = buildQuery(term, { ...rest, lang: undefined } as ArchiveQueryOptions);
      docs = await fetchDocs(qFallback);
    }

    return docs;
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

function stripHtml(value?: string): string | undefined {
  if (!value) return value;
  return value.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() || undefined;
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
  extras: {
    downloads?: number;
    collections?: unknown;
    mediatype?: string;
    languages?: string[];
    avgRating?: number;
    numReviews?: number;
    numFavorites?: number;
  },
) {
  const collections = toArray(extras.collections);
  (movie as any).archiveMetadata = {
    identifier,
    downloads: typeof extras.downloads === 'number' ? extras.downloads : undefined,
    collections: collections.length ? collections : undefined,
    mediatype: extras.mediatype,
    languages: extras.languages && extras.languages.length ? extras.languages : undefined,
    avgRating: typeof extras.avgRating === 'number' ? extras.avgRating : undefined,
    numReviews: typeof extras.numReviews === 'number' ? extras.numReviews : undefined,
    numFavorites: typeof extras.numFavorites === 'number' ? extras.numFavorites : undefined,
  };
  (movie as any).sourceHints = Array.from(
    new Set([...(Array.isArray((movie as any).sourceHints) ? (movie as any).sourceHints : []), 'internet-archive']),
  );
}
