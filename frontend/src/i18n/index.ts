import { createI18n } from 'vue-i18n';
import en from './messages/en';
import fr from './messages/fr';

const STORAGE_KEY = 'hypertube_locale';

const readInitialLocale = () => {
  if (typeof localStorage === 'undefined') return 'en';
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored && ['en', 'fr'].includes(stored)) return stored;
  const browser = navigator.language?.slice(0, 2).toLowerCase();
  if (browser && ['en', 'fr'].includes(browser)) return browser;
  return 'en';
};

export const i18n = createI18n({
  legacy: false,
  locale: readInitialLocale(),
  fallbackLocale: 'en',
  messages: { en, fr },
});

export const localeStorageKey = STORAGE_KEY;
