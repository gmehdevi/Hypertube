import axios, { type Method } from 'axios';
import { ref } from 'vue';

const AUTH_TOKEN_KEY = 'hypertube_token';
const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/v1',
  withCredentials: true,
});

export const authToken = ref<string | null>(localStorage.getItem(AUTH_TOKEN_KEY));

type JwtPayload = {
  exp?: number;
  [key: string]: unknown;
};

function decodeJwt(token: string): JwtPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const payload = atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(payload) as JwtPayload;
  } catch {
    return null;
  }
}

let refreshPromise: Promise<void> | null = null;

async function refreshTokenIfNeeded(apiInstance = api) {
  const token = authToken.value;
  if (!token) return;
  const payload = decodeJwt(token);
  if (!payload?.exp) return;
  const now = Date.now() / 1000;
  const remaining = payload.exp - now;
  // Only refresh when the token is close to expiry (e.g. less than 5 minutes left).
  if (remaining > 5 * 60) return;

  if (refreshPromise) {
    await refreshPromise;
    return;
  }

  refreshPromise = (async () => {
    try {
      const res = await apiInstance.post<{ accessToken: string }>(
        '/auth/refresh',
      );
      const newToken = res.data?.accessToken;
      if (newToken) {
        setAuthToken(newToken);
      } else {
        setAuthToken(null);
      }
    } catch {
      setAuthToken(null);
    } finally {
      refreshPromise = null;
    }
  })();

  await refreshPromise;
}

api.interceptors.request.use((config) => {
  if (authToken.value) {
    config.headers = {
      ...config.headers,
      Authorization: `Bearer ${authToken.value}`,
    };
  }
  return config;
});

export function setAuthToken(token: string | null) {
  authToken.value = token;
  if (token) {
    localStorage.setItem(AUTH_TOKEN_KEY, token);
    api.defaults.headers.common.Authorization = `Bearer ${token}`;
  } else {
    localStorage.removeItem(AUTH_TOKEN_KEY);
    delete api.defaults.headers.common.Authorization;
  }
}

type RequestOptions<TData, TParams> = {
  data?: TData;
  params?: TParams;
};

export function useApi() {
  const loading = ref(false);
  const error = ref<string | null>(null);

  const request = async <TResponse, TData = unknown, TParams = Record<string, unknown>>(
    method: Method,
    url: string,
    options?: RequestOptions<TData, TParams>,
  ): Promise<TResponse | null> => {
    loading.value = true;
    error.value = null;
    try {
      if (authToken.value) {
        await refreshTokenIfNeeded(api);
      }
      const response = await api.request<TResponse>({ method, url, data: options?.data, params: options?.params });
      return response.data;
    } catch (err) {
      if (axios.isAxiosError(err)) {
        error.value = (err.response?.data as { message?: string })?.message || err.message;
      } else if (err instanceof Error) {
        error.value = err.message;
      } else {
        error.value = 'Request failed';
      }
      return null;
    } finally {
      loading.value = false;
    }
  };

  return { api, request, loading, error, authToken };
}

export { api };
