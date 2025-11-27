import { ref, onMounted } from 'vue';
import { useTheme } from 'vuetify';

const STORAGE_KEY = 'hypertube-theme';
const availableThemes = ['light', 'dark', 'sunset'] as const;

export type ThemeName = (typeof availableThemes)[number];

export function useThemeSwitcher() {
  const theme = useTheme();
  const current = ref<ThemeName>('light');

  const apply = (name: ThemeName) => {
    current.value = name;
    theme.change(name);
    localStorage.setItem(STORAGE_KEY, name);
  };

  const toggle = () => {
    const idx = availableThemes.indexOf(current.value);
    const next = availableThemes[(idx + 1) % availableThemes.length];
    apply(next);
  };

  onMounted(() => {
    const saved = localStorage.getItem(STORAGE_KEY) as ThemeName | null;
    if (saved && availableThemes.includes(saved)) {
      apply(saved);
    } else {
      apply(current.value);
    }
  });

  return {
    current,
    availableThemes,
    apply,
    toggle,
  };
}
