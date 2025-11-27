import { EntityId, IsoDateString, LanguageCode } from './common';
export type AuthProviderName = 'local' | 'google' | '42' | string;
export interface OAuthProviderLink {
    provider: AuthProviderName;
    providerId?: string;
    linkedAt?: IsoDateString;
}
export interface UserPublic {
    id: EntityId;
    username: string;
    avatarUrl?: string | null;
}
export interface UserProfile extends UserPublic {
    email?: string;
    firstName?: string;
    lastName?: string;
    preferredLanguage?: LanguageCode;
    bio?: string | null;
    createdAt?: IsoDateString;
    updatedAt?: IsoDateString;
    oauthProviders?: OAuthProviderLink[];
}
export interface UserRegistrationPayload {
    username: string;
    email: string;
    password: string;
    firstName: string;
    lastName: string;
    preferredLanguage?: LanguageCode;
    avatarUrl?: string | null;
}
export interface UserUpdatePayload {
    username?: string;
    email?: string;
    password?: string;
    firstName?: string;
    lastName?: string;
    preferredLanguage?: LanguageCode;
    avatarUrl?: string | null;
    bio?: string | null;
}
export interface PasswordResetRequestPayload {
    email: string;
}
export interface PasswordResetPayload {
    token: string;
    newPassword: string;
}
