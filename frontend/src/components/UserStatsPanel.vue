<template>
  <div v-if="hasContent">
    <h2 class="text-h6 mb-3">{{ t('profile.statsTitle') }}</h2>

    <div class="d-flex flex-wrap ga-2 mb-4">
      <v-chip v-if="stats?.totalWatchTimeSeconds && stats.totalWatchTimeSeconds > 0" size="small" color="primary" variant="tonal">
        {{ t('profile.totalWatchTime') }}: {{ formattedWatchTime }}
      </v-chip>
      <v-chip v-if="stats?.completedMoviesCount && stats.completedMoviesCount > 0" size="small" color="secondary" variant="tonal">
        {{ t('profile.completedMovies') }}: {{ stats.completedMoviesCount }}
      </v-chip>
      <v-chip v-if="stats?.rewatchCount && stats.rewatchCount > 0" size="small" color="deep-purple" variant="tonal">
        {{ t('profile.rewatches') }}: {{ stats.rewatchCount }}
      </v-chip>
    </div>

    <div v-if="stats?.topGenres && stats.topGenres.length" class="mb-4">
      <div class="text-subtitle-2 mb-2">
        {{ t('profile.topGenres') }}
      </div>
      <div class="d-flex flex-wrap ga-2">
        <v-chip
          v-for="g in topGenresLimited"
          :key="g.genre"
          size="small"
          variant="outlined"
        >
          {{ g.genre }} · {{ formatSeconds(g.seconds) }}
        </v-chip>
      </div>
    </div>

    <div v-if="stats?.recentMovies && stats.recentMovies.length">
      <div class="text-subtitle-2 mb-2">
        {{ t('profile.recentlyWatched') }}
      </div>
      <v-skeleton-loader
        v-if="loading && !stats"
        type="list-item-two-line"
        class="mb-2"
        v-for="i in 3"
        :key="'skeleton-' + i"
      />
      <v-list v-else density="comfortable">
        <v-list-item
          v-for="item in stats.recentMovies"
          :key="item.movieId + item.lastWatchedAt"
          :to="`/movies/${item.movieId}`"
        >
          <template #prepend>
            <v-avatar size="40">
              <v-img
                :src="item.posterUrl || fallbackPoster(item.title)"
                alt="poster"
              />
            </v-avatar>
          </template>
          <v-list-item-title>
            {{ item.title }}
          </v-list-item-title>
          <v-list-item-subtitle>
            <span class="text-caption text-medium-emphasis">
              {{ formatDate(item.lastWatchedAt) }}
              <span v-if="item.progressSeconds !== null && item.progressSeconds !== undefined && !item.watched">
                · {{ Math.round(progressPercent(item.progressSeconds)) }}%
              </span>
            </span>
          </v-list-item-subtitle>
        </v-list-item>
      </v-list>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { UserStats } from '@hypertube/shared/types';

const props = defineProps<{
  stats: UserStats | null;
  loading: boolean;
}>();

const { t } = useI18n();

const hasContent = computed(() => {
  const s = props.stats;
  if (!s) return false;
  if (s.totalWatchTimeSeconds > 0) return true;
  if (s.completedMoviesCount > 0) return true;
  if (s.rewatchCount > 0) return true;
  if (s.topGenres?.length) return true;
  if (s.recentMovies?.length) return true;
  return false;
});

const topGenresLimited = computed(() => props.stats?.topGenres?.slice(0, 5) || []);

const formattedWatchTime = computed(() => formatSeconds(props.stats?.totalWatchTimeSeconds || 0));

const formatSeconds = (seconds: number) => {
  const totalMinutes = Math.floor(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours <= 0) return `${minutes}m`;
  if (minutes <= 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
};

const formatDate = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
};

const progressPercent = (progressSeconds: number) => {
  // Percentage is only approximate without knowing movie duration.
  // Frontend can adjust later if duration is available.
  // For now, show a simple capped value.
  const minutes = progressSeconds / 60;
  const capped = Math.min(100, Math.max(0, minutes));
  return capped;
};

const fallbackPoster = (title: string) =>
  `https://placehold.co/80x120?text=${encodeURIComponent(title)}`;
</script>
