import { EntityId, ExternalRef, IsoDateString, LanguageCode } from './common';
import { SubtitleTrack } from './subtitles';
import { UserMovieStatus } from './status';

export interface CastMember {
  name: string;
  role?: string;
}

export interface TorrentVariant {
  source: string;
  name?: string;
  quality?: string;
  type?: string;
  magnet?: string;
  url?: string;
  seeds?: number;
  peers?: number;
  sizeBytes?: number;
}

export interface ArchiveMetadata {
  identifier?: string;
  collections?: string[];
  downloads?: number;
  mediatype?: string;
  languages?: string[];
}

export interface MovieSummary {
  id: EntityId;
  title: string;
  slug: string;
  originalTitle?: string;
  year?: number;
  rating?: number;
  runtimeMinutes?: number;
  durationSeconds?: number;
  imdbId?: string;
  posterUrl?: string | null;
  backdropUrl?: string | null;
  synopsis?: string;
  genres?: string[];
  languages?: LanguageCode[];
  sourceHints?: string[];
  archiveMetadata?: ArchiveMetadata;
  sources?: ExternalRef[];
  torrents?: TorrentVariant[];
  userStatus?: UserMovieStatus | null;
  commentCount?: number;
  subtitleLanguages?: LanguageCode[];
  createdAt?: IsoDateString;
  updatedAt?: IsoDateString;
}

export interface MovieDetail extends MovieSummary {
  cast?: CastMember[];
  directors?: string[];
  writers?: string[];
   producers?: string[];
  subtitles?: SubtitleTrack[];
  storagePath?: string;
}
