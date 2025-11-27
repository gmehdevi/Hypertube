import { EntityId, ExternalRef, ImageAsset, IsoDateString, LanguageCode } from './common';
import { SubtitleTrack } from './subtitles';
import { UserMovieStatus } from './status';
export interface CastMember {
    name: string;
    role?: string;
}
export interface TorrentVariant {
    source: string;
    quality?: string;
    type?: string;
    magnet?: string;
    url?: string;
    seeds?: number;
    peers?: number;
    sizeBytes?: number;
}
export interface MovieSummary {
    id: EntityId;
    title: string;
    slug?: string;
    year?: number;
    rating?: number;
    runtimeMinutes?: number;
    imdbId?: string;
    poster?: ImageAsset;
    backdrop?: ImageAsset;
    genres?: string[];
    languages?: LanguageCode[];
    sources?: ExternalRef[];
    torrents?: TorrentVariant[];
    watched?: boolean;
    userStatus?: UserMovieStatus;
    commentCount?: number;
    subtitleLanguages?: LanguageCode[];
    createdAt?: IsoDateString;
    updatedAt?: IsoDateString;
}
export interface MovieDetail extends MovieSummary {
    synopsis?: string;
    cast?: CastMember[];
    directors?: string[];
    writers?: string[];
    subtitles?: SubtitleTrack[];
    storagePath?: string;
    durationSeconds?: number;
}
