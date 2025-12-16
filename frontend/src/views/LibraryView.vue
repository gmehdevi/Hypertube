<template>
  <div class="d-flex flex-column align-center mb-4 ga-3">
    <v-card class="w-100 mb-4" style="max-width: 960px">
      <v-card-text class="d-flex flex-column ga-3">
        <div class="d-flex ga-2 flex-wrap align-center justify-space-between w-100">
          <div class="d-flex ga-2 flex-wrap align-center">
            <v-btn-toggle
              v-if="tmdbEnabled"
              v-model="provider"
              density="comfortable"
            >
              <v-btn value="tmdb" size="small">TMDb</v-btn>
              <v-btn value="archive" size="small">Internet Archive</v-btn>
            </v-btn-toggle>
            <span v-else class="text-body-2 text-medium-emphasis">
              Internet Archive
            </span>
          </div>
          <div class="d-flex ga-2 flex-wrap">
            <v-btn color="primary" prepend-icon="mdi-refresh" @click="reload" :loading="loading">
              {{ t('common.refresh') }}
            </v-btn>
            <v-btn variant="text" @click="resetFilters" :disabled="loading">
              {{ t('library.reset') }}
            </v-btn>
          </div>
        </div>

        <div class="d-flex ga-3 flex-wrap align-center w-100">
          <v-text-field
            v-model="search"
            :label="t('common.search')"
            density="comfortable"
            prepend-inner-icon="mdi-magnify"
            hide-details
            class="flex-1"
          />
          <div class="d-flex ga-2 flex-wrap align-center">
            <v-select
              v-model="sortBy"
              :items="sortOptions"
              :label="t('common.sortBy')"
              density="comfortable"
              hide-details
              style="min-width: 140px"
            />
            <v-btn-toggle v-model="sortOrder" density="comfortable">
              <v-btn value="ASC" size="small">{{ t('common.sortAsc') }}</v-btn>
              <v-btn value="DESC" size="small">{{ t('common.sortDesc') }}</v-btn>
            </v-btn-toggle>
          </div>
        </div>

        <div class="d-flex ga-3 flex-wrap justify-center w-100">
          <v-slider
            v-model="minRating"
            :min="0"
            :max="10"
            :step="0.5"
            :label="t('common.minRating')"
            :disabled="provider === 'archive'"
            thumb-label
            hide-details
            class="flex-1"
            style="max-width: 320px"
          />
          <v-range-slider
            v-model="yearRange"
            :min="1900"
            :max="new Date().getFullYear() + 1"
            step="1"
            :label="t('common.yearRange')"
            thumb-label
            hide-details
            class="flex-1"
          />
        </div>

        <div class="d-flex ga-2 flex-wrap justify-center align-center w-100">
          <template v-if="provider === 'archive'">
            <v-text-field
              v-model="genre"
              density="compact"
              variant="outlined"
              clearable
              class="flex-1"
              style="min-width: 200px; max-width: 640px"
              prepend-inner-icon="mdi-tag"
              label="Internet Archive subject"
              hide-details
              placeholder="e.g. Drama, silent film"
            />
          </template>
          <template v-else>
            <v-chip-group v-model="genre" column>
              <v-chip
                v-for="g in genreOptions"
                :key="g"
                :value="g"
                size="small"
                :color="genre === g ? 'primary' : undefined"
                :variant="genre === g ? 'elevated' : 'outlined'"
              >
                {{ g }}
              </v-chip>
            </v-chip-group>
          </template>
          <v-spacer />
          <v-checkbox
            v-model="favoritesOnly"
            :label="t('common.favoritesOnly')"
            hide-details
            density="compact"
          />
        </div>
      </v-card-text>
    </v-card>
  </div>

  <v-alert v-if="loadError" type="error" variant="tonal" class="mb-4">
    {{ loadError }}
  </v-alert>

  <v-row>
    <v-col v-for="movie in movies" :key="movie.id" cols="12" sm="6" md="3">
      <v-card :to="`/movies/${movie.id}`" class="cursor-pointer" hover>
        <v-img
          :src="movie.posterUrl || fallbackPoster(movie.title)"
          height="220"
          cover
          :alt="movie.title"
        />
        <v-card-text>
          <div class="d-flex justify-space-between align-center">
            <div>
              <div class="text-subtitle-1 font-weight-medium">{{ movie.title }}</div>
              <div class="text-caption text-medium-emphasis">
                <span>{{ movie.year || '—' }}</span>
                <span class="ms-2">·</span>
                <span class="ms-2">Rating: {{ movie.rating ?? '—' }}</span>
              </div>
            </div>
            <v-chip v-if="movie.userStatus?.watched" size="small" color="success" variant="tonal" class="ms-2">
              Watched
            </v-chip>
          </div>
        </v-card-text>
      </v-card>
    </v-col>
  </v-row>

  <div ref="sentinel" class="text-center py-6 text-medium-emphasis">
    <v-progress-circular v-if="loading" indeterminate color="primary" size="32" />
    <div v-else-if="!hasMore">{{ t('common.endOfList') }}</div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useApi } from '../composables/useApi';
import type { MovieSummary, Paginated } from '@hypertube/shared/types';
import { i18n } from '../i18n';

const search = ref('');
const movies = ref<MovieSummary[]>([]);
const loading = ref(false);
const loadError = ref<string | null>(null);
const page = ref(1);
const hasMore = ref(true);
const sentinel = ref<HTMLElement | null>(null);
let observer: IntersectionObserver | null = null;
let reloadTimeout: number | null = null;
let lastRequestId = 0;

const tmdbEnabled = import.meta.env.VITE_ENABLE_TMDB !== 'false';

const provider = ref<'tmdb' | 'archive'>(tmdbEnabled ? 'tmdb' : 'archive');
const sortBy = ref<'title' | 'year' | 'rating'>('title');
const sortOrder = ref<'ASC' | 'DESC'>('ASC');
const minRating = ref(0);
const yearRange = ref<[number, number] | null>(null);
const genre = ref<string | null>(null);
const favoritesOnly = ref(false);

const sortOptions = computed(() => [
  { title: t('library.sortName'), value: 'title' },
  { title: t('library.sortYear'), value: 'year' },
  { title: t('library.sortRating'), value: 'rating' },
]);

const tmdbGenreOptions = ['Action', 'Comedy', 'Drama', 'Horror', 'Romance', 'Sci-Fi', 'Thriller', 'Animation'];
const genreOptions = computed(() => tmdbGenreOptions);

const { request } = useApi();
const { t } = useI18n();

const fallbackPoster = (title: string) => `https://placehold.co/400x600?text=${encodeURIComponent(title)}`;

const loadMovies = async (append = false, ignoreLoading = false) => {
  if (!ignoreLoading && (loading.value || (append && !hasMore.value))) return;
  const requestId = ++lastRequestId;
  loading.value = true;
  loadError.value = null;
  const res = await request<Paginated<MovieSummary>>('get', '/movies', {
    params: {
      search: search.value || undefined,
      page: page.value,
      lang: i18n.global.locale.value,
      source: tmdbEnabled ? provider.value : 'archive',
      sortBy: sortBy.value,
      order: sortOrder.value,
      minRating: provider.value === 'archive' ? undefined : minRating.value || undefined,
      minYear: yearRange.value ? yearRange.value[0] : undefined,
      maxYear: yearRange.value ? yearRange.value[1] : undefined,
      genre: genre.value || undefined,
      favoritesOnly: favoritesOnly.value || undefined,
    },
  });
  // Ignore responses from stale requests
  if (requestId !== lastRequestId) {
    loading.value = false;
    return;
  }

  if (res?.items) {
    const chunk = res.items;
    movies.value = append ? [...movies.value, ...chunk] : chunk;
    hasMore.value = !!res.hasMore;
    const nextPage = res.page ?? page.value;
    page.value = append ? nextPage + 1 : nextPage + 1;
  } else {
    loadError.value = loadError.value || t('library.loadFailed');
    hasMore.value = false;
  }
  loading.value = false;
};

const reload = () => {
  movies.value = [];
  page.value = 1;
  hasMore.value = true;
  loadMovies(false, true);
};

const setupObserver = () => {
  observer = new IntersectionObserver(
    (entries) => {
      if (entries[0].isIntersecting) {
        loadMovies(true);
      }
    },
    { rootMargin: '400px' },
  );
  if (sentinel.value) {
    observer.observe(sentinel.value);
  }
};

watch([provider, search, sortBy, sortOrder, minRating, yearRange, genre, favoritesOnly], () => {
  if (reloadTimeout !== null) {
    clearTimeout(reloadTimeout);
  }
  reloadTimeout = window.setTimeout(() => {
    reload();
  }, 350);
});

watch(provider, () => {
  genre.value = null;
  if (provider.value === 'archive') {
    minRating.value = 0;
  }
  // When switching providers, reload immediately to avoid stale results.
  if (reloadTimeout !== null) {
    clearTimeout(reloadTimeout);
    reloadTimeout = null;
  }
  reload();
});

onMounted(() => {
  loadMovies(false, true);
  setupObserver();
});

onBeforeUnmount(() => {
  observer?.disconnect();
});

// Reload the current page when the UI language changes so that
// titles, metadata and provider-specific content match the selected
// locale.
watch(
  () => i18n.global.locale.value,
  () => {
    if (reloadTimeout !== null) {
      clearTimeout(reloadTimeout);
      reloadTimeout = null;
    }
    reload();
  },
);

const resetFilters = () => {
  provider.value = tmdbEnabled ? 'tmdb' : 'archive';
  search.value = '';
  sortBy.value = 'title';
  sortOrder.value = 'ASC';
  minRating.value = 0;
  yearRange.value = null;
  genre.value = null;
  favoritesOnly.value = false;
};
</script>
