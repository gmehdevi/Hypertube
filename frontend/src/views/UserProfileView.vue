<template>
  <v-card max-width="720" class="mx-auto my-8" elevation="3">
    <v-card-title>{{ t('common.userProfile') }}</v-card-title>
    <v-card-text>
      <div class="d-flex ga-4 align-center">
        <v-avatar size="80">
          <v-img :src="avatarSrc(profile?.avatarUrl, 'large')" />
        </v-avatar>
        <div>
          <div class="text-subtitle-1 font-weight-medium">
            {{ profile?.username || 'User' }}
          </div>
          <div class="text-caption text-medium-emphasis">
            {{ profile?.firstName }} {{ profile?.lastName }}
          </div>
        </div>
      </div>
      <div v-if="profile?.bio" class="mt-4">
        <div class="text-subtitle-2 font-weight-medium mb-1">
          {{ t('profile.bioLabel') || 'Bio' }}
        </div>
        <div class="text-body-2 text-medium-emphasis">
          {{ profile.bio }}
        </div>
      </div>

      <v-divider v-if="hasStats" class="my-6" />

      <UserStatsPanel
        v-if="hasStats"
        :stats="stats"
        :loading="statsLoading"
      />
    </v-card-text>
  </v-card>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import { useApi } from '../composables/useApi';
import { avatarSrc } from '../utils/avatar';
import type { UserProfile, UserStats } from '@hypertube/shared/types';
import UserStatsPanel from '../components/UserStatsPanel.vue';

const route = useRoute();
const profile = ref<UserProfile | null>(null);
const stats = ref<UserStats | null>(null);
const statsLoading = ref(false);
const { request } = useApi();
const { t } = useI18n();

const hasStats = computed(() => {
  const s = stats.value;
  if (!s) return false;
  if (s.totalWatchTimeSeconds > 0) return true;
  if (s.completedMoviesCount > 0) return true;
  if (s.rewatchCount > 0) return true;
  if (s.topGenres?.length) return true;
  if (s.recentMovies?.length) return true;
  return false;
});

const loadProfile = async () => {
  const id = route.params.id as string;
  profile.value = await request<UserProfile>('get', `/users/${id}/public`);
};

const loadStats = async () => {
  const id = route.params.id as string;
  statsLoading.value = true;
  const res = await request<UserStats>('get', `/users/${id}/stats`);
  stats.value = res;
  statsLoading.value = false;
};

onMounted(async () => {
  await loadProfile();
  await loadStats().catch(() => {
    statsLoading.value = false;
  });
});
</script>
