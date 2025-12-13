<template>
  <v-container class="py-8">
    <h1 class="text-h5 mb-4">{{ t('activity.title') }}</h1>
    <p class="text-body-2 text-medium-emphasis mb-6">
      {{ t('activity.latestCommentsSubtitle') }}
    </p>

    <v-alert v-if="error" type="error" variant="tonal" class="mb-4">
      {{ error }}
    </v-alert>

    <v-skeleton-loader
      v-if="loading && !comments.length"
      type="list-item-two-line"
      class="mb-2"
      v-for="i in 5"
      :key="i"
    />

    <v-alert
      v-else-if="!comments.length && !error"
      type="info"
      variant="tonal"
      class="mb-4"
    >
      {{ t('activity.noComments') }}
    </v-alert>

    <v-list v-else density="comfortable">
      <v-list-item
        v-for="comment in comments"
        :key="comment.id"
        :to="`/movies/${comment.movieSlug || comment.movieId}`"
      >
        <template #prepend>
          <RouterLink
            :to="`/users/${comment.author.id}`"
            class="text-decoration-none"
          >
            <v-avatar size="40">
              <v-img
                :src="comment.author.avatarUrl || defaultAvatar"
                alt="avatar"
              />
            </v-avatar>
          </RouterLink>
        </template>
        <v-list-item-title>
          <RouterLink
            :to="`/users/${comment.author.id}`"
            class="text-decoration-none font-weight-medium"
          >
            {{ comment.author.username }}
          </RouterLink>
          <span class="text-medium-emphasis ms-1">
            {{ t('activity.commentedOn') }}
            <span class="font-italic">
              {{ comment.movieTitle || t('activity.aMovie') }}
            </span>
          </span>
        </v-list-item-title>
        <v-list-item-subtitle>
          <span class="text-body-2">{{ comment.content }}</span>
        </v-list-item-subtitle>
        <template #append>
          <div class="d-flex flex-column align-end">
            <span class="text-caption text-medium-emphasis">
              {{ formatDate(comment.createdAt) }}
            </span>
            <v-avatar
              v-if="comment.moviePosterUrl"
              size="40"
              class="mt-1"
            >
              <v-img :src="comment.moviePosterUrl" alt="poster" />
            </v-avatar>
          </div>
        </template>
      </v-list-item>
    </v-list>

    <v-divider class="my-6" />

    <h2 class="text-h6 mb-4">{{ t('activity.recentFavorites') }}</h2>

    <v-skeleton-loader
      v-if="favoritesLoading && !favorites.length"
      type="list-item-avatar"
      class="mb-2"
      v-for="i in 3"
      :key="'fav-' + i"
    />

    <v-alert
      v-else-if="!favorites.length"
      type="info"
      variant="tonal"
      class="mb-2"
    >
      {{ t('activity.noFavorites') }}
    </v-alert>

    <v-list v-else density="comfortable">
      <v-list-item
        v-for="fav in favorites"
        :key="fav.user.username + String(fav.movieId) + String(fav.favoriteAt)"
        :to="`/movies/${fav.movieSlug || fav.movieId}`"
      >
        <template #prepend>
          <RouterLink
            :to="`/users/${fav.user.id}`"
            class="text-decoration-none"
          >
            <v-avatar size="40">
              <v-img :src="fav.user.avatarUrl || defaultAvatar" alt="avatar" />
            </v-avatar>
          </RouterLink>
        </template>
        <v-list-item-title>
          <RouterLink
            :to="`/users/${fav.user.id}`"
            class="text-decoration-none font-weight-medium"
          >
            {{ fav.user.username }}
          </RouterLink>
          <span class="text-medium-emphasis ms-1">
            {{ t('activity.favorited') }}
            <span class="font-italic">
              {{ fav.movieTitle || t('activity.aMovie') }}
            </span>
          </span>
        </v-list-item-title>
        <v-list-item-subtitle>
          <span class="text-caption text-medium-emphasis">
            {{ fav.favoriteAt ? formatDate(fav.favoriteAt) : '' }}
          </span>
        </v-list-item-subtitle>
        <template #append>
          <v-avatar
            v-if="fav.moviePosterUrl"
            size="40"
          >
            <v-img :src="fav.moviePosterUrl" alt="poster" />
          </v-avatar>
        </template>
      </v-list-item>
    </v-list>
  </v-container>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useApi } from '../composables/useApi';
import type { CommentDTO } from '@hypertube/shared/types';

const comments = ref<CommentDTO[]>([]);
const loading = ref(false);
const error = ref('');
const defaultAvatar = 'https://placehold.co/80x80?text=User';

type FavoriteActivity = {
  movieId: string;
  movieSlug?: string;
  user: {
    id: string;
    username: string;
    avatarUrl?: string | null;
  };
  favoriteAt: string | null;
  movieTitle?: string;
  moviePosterUrl?: string | null;
};

const favorites = ref<FavoriteActivity[]>([]);
const favoritesLoading = ref(false);

const { request } = useApi();
const { t } = useI18n();

const load = async () => {
  loading.value = true;
  error.value = '';
  const res = await request<CommentDTO[]>('get', '/comments', {
    params: { limit: 100 },
  });
  if (res) {
    comments.value = res;
  } else {
    error.value = t('activity.loadFailed');
  }
  loading.value = false;
};

const loadFavorites = async () => {
  favoritesLoading.value = true;
  const res = await request<FavoriteActivity[]>('get', '/activity/favorites', {
    params: { limit: 50 },
  });
  if (res) {
    favorites.value = res;
  }
  favoritesLoading.value = false;
};

const formatDate = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
};

onMounted(load);
onMounted(loadFavorites);
</script>
