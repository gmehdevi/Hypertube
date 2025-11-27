import { AuthProviderName, UserProfile } from './user';
export interface AuthTokens {
    accessToken: string;
    refreshToken?: string;
    tokenType?: string;
    expiresIn?: number;
}
export interface LoginPayload {
    usernameOrEmail: string;
    password: string;
    rememberMe?: boolean;
}
export interface OAuthTokenRequest {
    grantType?: string;
    clientId: string;
    clientSecret: string;
    username?: string;
    password?: string;
    refreshToken?: string;
    scope?: string;
}
export interface OAuthTokenResponse extends AuthTokens {
    scope?: string;
    user?: UserProfile;
    provider?: AuthProviderName;
}
