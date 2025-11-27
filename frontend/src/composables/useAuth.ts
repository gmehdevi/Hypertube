import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import type { UserProfile } from '@hypertube/shared/types';
import { useApi, setAuthToken, authToken, api } from './useApi';
import { i18n, localeStorageKey } from '../i18n';

const STORAGE_USER = 'hypertube_user';
const supportedLocales = ['en', 'fr'];
let authInterceptorRegistered = false;

const storedUser = localStorage.getItem(STORAGE_USER);
const user = ref<UserProfile | null>(storedUser ? JSON.parse(storedUser) : null);
const sessionChecked = ref(!!user.value);

if (authToken.value) {
  // keep auth header in sync when reloading
  setAuthToken(authToken.value);
}

const applyLocale = (preferred?: string | null) => {
  const lang = supportedLocales.includes((preferred || '').toLowerCase()) ? preferred!.toLowerCase() : 'en';
  i18n.global.locale.value = lang;
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(localeStorageKey, lang);
  }
};

// Apply locale on initial load if user persisted
if (user.value?.preferredLanguage) {
  applyLocale(user.value.preferredLanguage);
}

const setUserProfile = (profile: UserProfile | null) => {
  user.value = profile;
  if (profile) {
    localStorage.setItem(STORAGE_USER, JSON.stringify(profile));
    applyLocale(profile.preferredLanguage);
    sessionChecked.value = true;
  } else {
    localStorage.removeItem(STORAGE_USER);
    applyLocale('en');
    sessionChecked.value = false;
  }
};

const ensureSession = async (): Promise<UserProfile | null> => {
  if (sessionChecked.value && user.value) return user.value;
  if (!authToken.value) {
    sessionChecked.value = true;
    return null;
  }
  const { request } = useApi();
  const me = await request<UserProfile>('get', '/users/me');
  if (me) {
    setUserProfile(me);
    sessionChecked.value = true;
    return me;
  }
  setUserProfile(null);
  setAuthToken(null);
  sessionChecked.value = true;
  return null;
};

const redirectToLogin = () => {
  if (typeof window === 'undefined') return;
  const currentPath = window.location.pathname + window.location.search + window.location.hash;
  if (window.location.pathname === '/login') return;
  const loginUrl = new URL('/login', window.location.origin);
  loginUrl.searchParams.set('redirect', currentPath);
  window.location.assign(loginUrl.toString());
};

const registerUnauthorizedInterceptor = () => {
  if (authInterceptorRegistered) return;
  api.interceptors.response.use(
    (response) => response,
    (error) => {
      if (error?.response?.status === 401) {
        setAuthToken(null);
        setUserProfile(null);
        redirectToLogin();
      }
      return Promise.reject(error);
    },
  );
  authInterceptorRegistered = true;
};

const setLocalePreference = (lang: string) => {
  if (user.value) {
    setUserProfile({ ...user.value, preferredLanguage: lang });
  } else {
    applyLocale(lang);
  }
};

registerUnauthorizedInterceptor();

export { user, authToken, setUserProfile, ensureSession, setLocalePreference };

export function useAuth() {
  const router = useRouter();
  const { request, loading, error } = useApi();

  const isAuthenticated = computed(() => !!user.value && !!authToken.value);

  const login = async (payload: { usernameOrEmail: string; password: string; rememberMe?: boolean }) => {
    const res = await request<{ accessToken: string; user: UserProfile }>('post', '/auth/login', {
      data: payload,
    });
    if (res?.accessToken && res.user) {
      setAuthToken(res.accessToken);
      setUserProfile(res.user);
      return true;
    }
    return false;
  };

  const register = async (payload: any) => {
    const res = await request<{ accessToken: string; user: UserProfile }>('post', '/auth/register', {
      data: payload,
    });
    if (res?.accessToken && res.user) {
      setAuthToken(res.accessToken);
      setUserProfile(res.user);
      return true;
    }
    return false;
  };

  const logout = async () => {
    setUserProfile(null);
    setAuthToken(null);
    sessionChecked.value = false;
    await router.push('/');
  };

  return {
    user,
    authToken,
    loading,
    error,
    isAuthenticated,
    setUserProfile,
    login,
    register,
    logout,
  };
}
