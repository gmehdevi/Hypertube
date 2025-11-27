import axios from 'axios';
import { ref } from 'vue';

const AUTH_TOKEN_KEY = 'hypertube_token';
const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/v1',
  withCredentials: true,
});

// log env variables for debugging
console.log('VITE_API_BASE_URL:', import.meta.env.VITE_API_BASE_URL);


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

export function useApi() {
  const loading = ref(false);
  const error = ref<string | null>(null);

  const request = async <T>(method: string, url: string, options?: { data?: any; params?: any }): Promise<T | null> => {
    loading.value = true;
    error.value = null;
    try {
      const response = await api.request<T>({ method, url, data: options?.data, params: options?.params });
      return response.data;
    } catch (err: any) {
      error.value = err?.response?.data?.message || err.message || 'Request failed';
      return null;
    } finally {
      loading.value = false;
    }
  };

  return { api, request, loading, error, authToken };
}

export { api };
