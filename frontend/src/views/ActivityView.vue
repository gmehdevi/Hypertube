<template>
  <v-container class="py-8">
    <h1 class="text-h5 mb-6">{{ t('activity.title') }}</h1>

    <v-alert
      v-if="error"
      type="error"
      variant="tonal"
      class="mb-4"
    >
      {{ error }}
    </v-alert>

    <v-row class="mb-6">
      <v-col cols="12" md="6">
        <h2 class="text-h6 mb-3">
          {{ t('activity.latestCommentsSubtitle') }} 💬
        </h2>

        <template v-if="commentsLoading && comments.length === 0">
          <v-skeleton-loader
            v-for="i in 3"
            :key="`comments-skel-${i}`"
            type="list-item-two-line"
            class="mb-2"
          />
        </template>
        <template v-else-if="!comments.length">
          <v-alert type="info" variant="tonal">
            {{ t('activity.noComments') }}
          </v-alert>
        </template>
        <template v-else>
          <v-card
            v-for="comment in comments"
            :key="comment.id"
            variant="flat"
            class="mb-3"
          >
            <v-card-text class="pa-0">
              <v-list density="comfortable">
                <v-list-item
                  :value="`comment-${comment.id}`"
                  :to="`/movies/${comment.movieSlug || comment.movieId}`"
                >
                  <template #prepend>
                    <RouterLink
                      :to="`/users/${comment.author.id}`"
                      class="text-decoration-none"
                    >
                <v-avatar size="40">
                  <v-img
                    :src="avatarSrc(comment.author.avatarUrl)"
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
                    <span class="text-body-2">
                      {{ comment.content }}
                    </span>
                  </v-list-item-subtitle>
                  <template #append>
                    <div class="d-flex flex-column align-end">
                      <span class="text-caption text-medium-emphasis">
                        {{ formatDateTime(comment.createdAt) }}
                      </span>
                      <v-avatar
                        v-if="comment.moviePosterUrl"
                        size="40"
                        class="mt-1"
                      >
                        <v-img
                          :src="comment.moviePosterUrl"
                          alt="poster"
                        />
                      </v-avatar>
                    </div>
                  </template>
                </v-list-item>
              </v-list>
            </v-card-text>
          </v-card>
        </template>
      </v-col>

      <v-col cols="12" md="6" class="d-flex flex-column">
        <h2 class="text-h6 mb-3">
          {{ t('activity.recentFavorites') }} ❤️
        </h2>

        <template v-if="favoritesLoading && favorites.length === 0">
          <v-skeleton-loader
            v-for="i in 3"
            :key="`favorites-skel-${i}`"
            type="list-item-avatar-two-line"
            class="mb-2"
          />
        </template>
        <template v-else-if="!favorites.length">
          <v-alert type="info" variant="tonal">
            {{ t('activity.noFavorites') }}
          </v-alert>
        </template>
        <template v-else>
          <div class="favorites-column flex-grow-1">
            <v-card
              v-for="favorite in favorites"
              :key="`${favorite.user.id}-${favorite.movieId}-${favorite.favoriteAt || ''}`"
              variant="flat"
            >
              <v-card-text class="pa-0">
                <v-list density="comfortable">
                  <v-list-item
                    :value="`fav-${favorite.user.id}-${favorite.movieId}-${favorite.favoriteAt || ''}`"
                    :to="`/movies/${favorite.movieSlug || favorite.movieId}`"
                  >
                    <template #prepend>
                      <RouterLink
                        :to="`/users/${favorite.user.id}`"
                        class="text-decoration-none"
                      >
                        <v-avatar size="40">
                          <v-img
                            :src="avatarSrc(favorite.user.avatarUrl)"
                            alt="avatar"
                          />
                        </v-avatar>
                      </RouterLink>
                    </template>
                    <v-list-item-title>
                      <RouterLink
                        :to="`/users/${favorite.user.id}`"
                        class="text-decoration-none font-weight-medium"
                      >
                        {{ favorite.user.username }}
                      </RouterLink>
                      <span class="text-medium-emphasis ms-1">
                        {{ t('activity.favorited') }}
                        <span class="font-italic">
                          {{ favorite.movieTitle || t('activity.aMovie') }}
                        </span>
                      </span>
                    </v-list-item-title>
                    <v-list-item-subtitle>
                      <span class="text-caption text-medium-emphasis">
                        {{ favorite.favoriteAt ? formatDateTime(favorite.favoriteAt) : '' }}
                      </span>
                    </v-list-item-subtitle>
                    <template #append>
                      <v-avatar
                        v-if="favorite.moviePosterUrl"
                        size="40"
                      >
                        <v-img
                          :src="favorite.moviePosterUrl"
                          alt="poster"
                        />
                      </v-avatar>
                    </template>
                  </v-list-item>
                </v-list>
              </v-card-text>
            </v-card>
          </div>
        </template>
      </v-col>
    </v-row>

    <div
      v-if="(commentsHasMore || favoritesHasMore) && !loadingMore"
      class="text-center mt-6"
    >
      <v-btn
        variant="text"
        @click="loadMore"
      >
        {{ t('activity.loadMore') }}
      </v-btn>
    </div>

    <div
      v-else-if="loadingMore"
      class="text-center mt-6"
    >
      <v-progress-circular indeterminate color="primary" size="24" />
    </div>
  </v-container>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { avatarSrc } from '../utils/avatar';
import { formatDateTime } from '../utils/datetime';
import { useApi } from '../composables/useApi';
import type { CommentDTO } from '@hypertube/shared/types';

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

const comments = ref<CommentDTO[]>([]);
const favorites = ref<FavoriteActivity[]>([]);

const commentsPage = ref(1);
const favoritesPage = ref(1);

const commentsHasMore = ref(true);
const favoritesHasMore = ref(true);

const commentsLoading = ref(false);
const favoritesLoading = ref(false);
const loadingMore = ref(false);

const error = ref('');

const { request } = useApi();
const { t } = useI18n();

const PAGE_SIZE = 25;

const loadComments = async (page = 1, append = false) => {
  if (!append) {
    commentsLoading.value = true;
    error.value = '';
  }

  const res = await request<CommentDTO[]>('get', '/comments', {
    params: { limit: PAGE_SIZE, page },
  });

  if (res) {
    comments.value = append ? [...comments.value, ...res] : res;
    commentsHasMore.value = res.length === PAGE_SIZE;
    commentsPage.value = page;
  } else if (!append) {
    commentsHasMore.value = false;
    error.value = t('activity.loadFailed');
  }

  if (!append) {
    commentsLoading.value = false;
  }
};

const loadFavorites = async (page = 1, append = false) => {
  if (!append) {
    favoritesLoading.value = true;
  }

  const res = await request<FavoriteActivity[]>('get', '/activity/favorites', {
    params: { limit: PAGE_SIZE, page },
  });

  if (res) {
    favorites.value = append ? [...favorites.value, ...res] : res;
    favoritesHasMore.value = res.length === PAGE_SIZE;
    favoritesPage.value = page;
  } else if (!append) {
    favoritesHasMore.value = false;
  }

  if (!append) {
    favoritesLoading.value = false;
  }
};

const loadMore = async () => {
  if (!commentsHasMore.value && !favoritesHasMore.value) return;
  if (loadingMore.value) return;

  loadingMore.value = true;

  const nextCommentsPage = commentsHasMore.value
    ? commentsPage.value + 1
    : commentsPage.value;
  const nextFavoritesPage = favoritesHasMore.value
    ? favoritesPage.value + 1
    : favoritesPage.value;

  const tasks: Promise<void>[] = [];

  if (commentsHasMore.value) {
    tasks.push(loadComments(nextCommentsPage, true).then(() => {}));
  }
  if (favoritesHasMore.value) {
    tasks.push(loadFavorites(nextFavoritesPage, true).then(() => {}));
  }

  await Promise.all(tasks);

  loadingMore.value = false;
};

onMounted(async () => {
  comments.value = [];
  favorites.value = [];
  commentsPage.value = 1;
  favoritesPage.value = 1;
  commentsHasMore.value = true;
  favoritesHasMore.value = true;
  commentsLoading.value = false;
  favoritesLoading.value = false;
  loadingMore.value = false;
  error.value = '';

  await Promise.all([loadComments(1, false), loadFavorites(1, false)]);
});
</script>

<style scoped>
.favorites-column {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}
</style>
