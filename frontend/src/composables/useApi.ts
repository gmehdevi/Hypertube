import axios, { type Method } from 'axios';
import { ref } from 'vue';

const AUTH_TOKEN_KEY = 'hypertube_token';
const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/v1',
  withCredentials: true,
});

export const authToken = ref<string | null>(localStorage.getItem(AUTH_TOKEN_KEY));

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
