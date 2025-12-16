<template>
  <v-container class="py-12">
    <v-row class="align-center">
      <v-col cols="12" md="6">
        <h1 class="text-h4 mb-4">{{ t('common.welcome') }}</h1>
        <div class="d-flex ga-3">
          <v-btn color="primary" :to="{ path: '/library' }">{{ t('common.browseLibrary') }}</v-btn>
          <v-btn variant="outlined" :to="{ path: '/register' }">{{ t('common.register') }}</v-btn>
        </div>
      </v-col>
      <v-col cols="12" md="6">
        <v-sheet class="pa-6" rounded elevation="3">
          <div class="text-subtitle-1 font-weight-medium mb-4">{{ t('common.quickLinks') }}</div>
          <v-list density="compact">
            <v-list-item :to="{ path: '/login' }" :title="t('common.login')" />
            <v-list-item :to="{ path: '/register' }" :title="t('common.createAccount')" />
            <v-list-item :to="{ path: '/library' }" :title="t('common.library')" />
            <v-list-item :to="{ path: '/activity' }" :title="t('activity.title')" />
          </v-list>
        </v-sheet>
      </v-col>
    </v-row>

    <v-row v-if="topMovies.length" class="mt-10">
      <v-col cols="12">
        <h2 class="text-h5 mb-4">{{ t('common.topMovies') }}</h2>
      </v-col>
      <v-col v-for="movie in topMovies" :key="movie.id" cols="12" sm="6" md="3">
        <v-card :to="`/movies/${movie.id}`" class="cursor-pointer" hover>
          <v-img
            :src="movie.posterUrl || fallbackPoster(movie.title)"
            height="220"
            cover
            :alt="movie.title"
          />
          <v-card-text>
            <div class="text-subtitle-1 font-weight-medium">{{ movie.title }}</div>
            <div class="text-caption text-medium-emphasis">
              <span>{{ movie.year || '—' }}</span>
              <span class="ms-2">·</span>
              <span class="ms-2">
                {{ t('common.ratingLabel') }}: {{ movie.rating ?? '—' }}
              </span>
            </div>
          </v-card-text>
        </v-card>
      </v-col>
    </v-row>
  </v-container>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useApi } from '../composables/useApi';
import type { MovieSummary, Paginated } from '@hypertube/shared/types';
import { i18n } from '../i18n';

const { t } = useI18n();

const topMovies = ref<MovieSummary[]>([]);
const { request } = useApi();

const tmdbEnabled = import.meta.env.VITE_ENABLE_TMDB !== 'false';

const fallbackPoster = (title: string) => `https://placehold.co/400x600?text=${encodeURIComponent(title)}`;

const loadTopMovies = async () => {
  const lang = i18n.global.locale.value;

  const res = await request<Paginated<MovieSummary>>('get', '/movies', {
    params: {
      page: 1,
      pageSize: 12,
      lang,
      source: tmdbEnabled ? 'both' : 'archive',
    },
  });

  const items = res?.items ?? [];
  // Randomize order so TMDb and Internet Archive results are mixed.
  const shuffled = [...items];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  // Ensure we display a multiple of 4 movies as required.
  const count = Math.floor(shuffled.length / 4) * 4 || shuffled.length;
  topMovies.value = shuffled.slice(0, count);
};

onMounted(loadTopMovies);
</script>
