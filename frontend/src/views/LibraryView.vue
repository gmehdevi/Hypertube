<template>
  <div class="d-flex flex-column align-center mb-4 ga-3">
    <div class="d-flex ga-3 flex-wrap justify-center w-100" style="max-width: 960px">
      <v-text-field
        v-model="search"
        label="Search"
        density="comfortable"
        prepend-inner-icon="mdi-magnify"
        class="flex-1"
      />
      <v-btn color="primary" prepend-icon="mdi-refresh" @click="reload" :loading="loading">Refresh</v-btn>
    </div>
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
    <div v-else-if="!hasMore">End of list</div>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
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

const { request } = useApi();

const fallbackPoster = (title: string) => `https://placehold.co/400x600?text=${encodeURIComponent(title)}`;

const shuffleArray = (list: MovieSummary[]) => {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
};

const loadMovies = async (append = false) => {
  if (loading.value || (append && !hasMore.value)) return;
  loading.value = true;
  loadError.value = null;
  const res = await request<Paginated<MovieSummary>>('get', '/movies', {
    params: {
      search: search.value || undefined,
      page: page.value,
      lang: i18n.global.locale.value,
    },
  });
  if (res?.items) {
    const chunk = shuffleArray(res.items);
    movies.value = append ? [...movies.value, ...chunk] : chunk;
    hasMore.value = !!res.hasMore;
    const nextPage = res.page ?? page.value;
    page.value = append ? nextPage + 1 : nextPage + 1;
  } else {
    loadError.value = loadError.value || 'Failed to load movies';
    hasMore.value = false;
  }
  loading.value = false;
};

const reload = () => {
  movies.value = [];
  page.value = 1;
  hasMore.value = true;
  loadMovies();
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

const startPrefetch = () => {
  const tick = async () => {
    if (!loading.value && hasMore.value) {
      await loadMovies(true);
    }
    setTimeout(tick, 3000);
  };
  setTimeout(tick, 1500);
};

watch([search], () => {
  reload();
});

onMounted(() => {
  loadMovies();
  setupObserver();
  startPrefetch();
});

onBeforeUnmount(() => {
  observer?.disconnect();
});
</script>
