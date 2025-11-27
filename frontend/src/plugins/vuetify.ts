import 'vuetify/styles';
import { createVuetify } from 'vuetify';
import { aliases, mdi } from 'vuetify/iconsets/mdi';

const themes = {
  light: {
    dark: false,
    colors: {
      primary: '#0f766e',
      secondary: '#0ea5e9',
      accent: '#f97316',
      background: '#f8fafc',
      surface: '#ffffff',
    },
  },
  dark: {
    dark: true,
    colors: {
      primary: '#8b5cf6',
      secondary: '#22d3ee',
      accent: '#fbbf24',
      background: '#0b1224',
      surface: '#111827',
    },
  },
  sunset: {
    dark: false,
    colors: {
      primary: '#d946ef',
      secondary: '#fb7185',
      accent: '#f59e0b',
      background: '#fff7ed',
      surface: '#fff1f2',
    },
  },
};

export const vuetify = createVuetify({
  icons: {
    defaultSet: 'mdi',
    aliases,
    sets: {
      mdi,
    },
  },
  theme: {
    defaultTheme: 'light',
    themes,
  },
});
