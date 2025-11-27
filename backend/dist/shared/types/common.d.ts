export type EntityId = string;
export type IsoDateString = string;
export type LanguageCode = string;
export interface ExternalRef {
    source: string;
    id: string;
    url?: string;
}
export interface ImageAsset {
    url: string;
    width?: number;
    height?: number;
    type?: string;
    dominantColor?: string;
}
export interface Paginated<T> {
    items: T[];
    page: number;
    pageSize: number;
    total: number;
    hasMore: boolean;
}
export interface ApiErrorPayload {
    message: string;
    code?: string | number;
    details?: Record<string, unknown>;
}
