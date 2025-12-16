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

    <v-row class="mb-3">
      <v-col cols="12" md="6">
        <h2 class="text-h6 mb-3">
          {{ t('activity.latestCommentsSubtitle') }} 💬
        </h2>
      </v-col>
      <v-col cols="12" md="6">
        <h2 class="text-h6 mb-3">
          {{ t('activity.recentFavorites') }} ❤️
        </h2>
      </v-col>
    </v-row>

    <!-- Loading skeletons -->
    <v-row v-if="initialLoading">
      <v-col
        v-for="i in 5"
        :key="`pair-skel-${i}`"
        cols="12"
        class="mb-2"
      >
        <v-row>
          <v-col cols="12" md="6">
            <v-skeleton-loader type="list-item-two-line" />
          </v-col>
          <v-col cols="12" md="6">
            <v-skeleton-loader type="list-item-avatar-two-line" />
          </v-col>
        </v-row>
      </v-col>
    </v-row>

    <!-- Empty states -->
    <v-row v-else-if="pairCount === 0">
      <v-col cols="12" md="6" class="mb-2">
        <v-alert type="info" variant="tonal">
          {{ t('activity.noComments') }}
        </v-alert>
      </v-col>
      <v-col cols="12" md="6" class="mb-2">
        <v-alert type="info" variant="tonal">
          {{ t('activity.noFavorites') }}
        </v-alert>
      </v-col>
    </v-row>

    <!-- Paired rows: one comment + one favorite per row -->
    <v-row v-else>
      <v-col cols="12">
        <v-row
          v-for="(pair, index) in pairedItems"
          :key="`${pair.comment.id}-${pair.favorite.user.id}-${pair.favorite.movieId}-${pair.favorite.favoriteAt || ''}`"
          class="mb-3"
        >
          <!-- Comment cell -->
          <v-col cols="12" md="6">
            <v-card variant="flat">
              <v-card-text class="pa-0">
                <v-list density="comfortable">
                  <v-list-item
                    :value="`comment-${pair.comment.id}`"
                    :to="`/movies/${pair.comment.movieSlug || pair.comment.movieId}`"
                  >
                    <template #prepend>
                      <RouterLink
                        :to="`/users/${pair.comment.author.id}`"
                        class="text-decoration-none"
                      >
                        <v-avatar size="40">
                          <v-img
                            :src="pair.comment.author.avatarUrl || defaultAvatar"
                            alt="avatar"
                          />
                        </v-avatar>
                      </RouterLink>
                    </template>
                    <v-list-item-title>
                      <RouterLink
                        :to="`/users/${pair.comment.author.id}`"
                        class="text-decoration-none font-weight-medium"
                      >
                        {{ pair.comment.author.username }}
                      </RouterLink>
                      <span class="text-medium-emphasis ms-1">
                        {{ t('activity.commentedOn') }}
                        <span class="font-italic">
                          {{ pair.comment.movieTitle || t('activity.aMovie') }}
                        </span>
                      </span>
                    </v-list-item-title>
                    <v-list-item-subtitle>
                      <span class="text-body-2">
                        {{ pair.comment.content }}
                      </span>
                    </v-list-item-subtitle>
                    <template #append>
                      <div class="d-flex flex-column align-end">
                        <span class="text-caption text-medium-emphasis">
                          {{ formatDate(pair.comment.createdAt) }}
                        </span>
                        <v-avatar
                          v-if="pair.comment.moviePosterUrl"
                          size="40"
                          class="mt-1"
                        >
                          <v-img
                            :src="pair.comment.moviePosterUrl"
                            alt="poster"
                          />
                        </v-avatar>
                      </div>
                    </template>
                  </v-list-item>
                </v-list>
              </v-card-text>
            </v-card>
          </v-col>

          <!-- Favorite cell -->
          <v-col cols="12" md="6">
            <v-card variant="flat">
              <v-card-text class="pa-0">
                <v-list density="comfortable">
                  <v-list-item
                    :value="`fav-${pair.favorite.user.id}-${pair.favorite.movieId}-${pair.favorite.favoriteAt || ''}`"
                    :to="`/movies/${pair.favorite.movieSlug || pair.favorite.movieId}`"
                  >
                    <template #prepend>
                      <RouterLink
                        :to="`/users/${pair.favorite.user.id}`"
                        class="text-decoration-none"
                      >
                        <v-avatar size="40">
                          <v-img
                            :src="pair.favorite.user.avatarUrl || defaultAvatar"
                            alt="avatar"
                          />
                        </v-avatar>
                      </RouterLink>
                    </template>
                    <v-list-item-title>
                      <RouterLink
                        :to="`/users/${pair.favorite.user.id}`"
                        class="text-decoration-none font-weight-medium"
                      >
                        {{ pair.favorite.user.username }}
                      </RouterLink>
                      <span class="text-medium-emphasis ms-1">
                        {{ t('activity.favorited') }}
                        <span class="font-italic">
                          {{ pair.favorite.movieTitle || t('activity.aMovie') }}
                        </span>
                      </span>
                    </v-list-item-title>
                    <v-list-item-subtitle>
                      <span class="text-caption text-medium-emphasis">
                        {{ pair.favorite.favoriteAt ? formatDate(pair.favorite.favoriteAt) : '' }}
                      </span>
                    </v-list-item-subtitle>
                    <template #append>
                      <v-avatar
                        v-if="pair.favorite.moviePosterUrl"
                        size="40"
                      >
                        <v-img
                          :src="pair.favorite.moviePosterUrl"
                          alt="poster"
                        />
                      </v-avatar>
                    </template>
                  </v-list-item>
                </v-list>
              </v-card-text>
            </v-card>
          </v-col>
        </v-row>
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
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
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

const initialLoading = computed(
  () =>
    (commentsLoading.value || favoritesLoading.value) &&
    comments.value.length === 0 &&
    favorites.value.length === 0,
);

const error = ref('');
const defaultAvatar = 'https://placehold.co/80x80?text=User';

const { request } = useApi();
const { t } = useI18n();

const PAGE_SIZE = 25;

// Visible count is always the minimum of both lists so that the two
// columns stay perfectly aligned. Underlying arrays keep all data.
const pairCount = computed(() =>
  Math.min(comments.value.length, favorites.value.length),
);

const visibleComments = computed(() => {
  const count = pairCount.value;
  if (count === 0) {
    return [];
  }
  const slice = comments.value.slice(0, count);
  const ids = slice.map((c) => c.id);
  const uniqueIds = new Set(ids);
  if (uniqueIds.size !== ids.length) {
    // In the unlikely event of duplicate ids, keep first occurrence only.
    return slice.filter((comment, index) => ids.indexOf(comment.id) === index);
  }
  return slice;
});

const pairedItems = computed(() => {
  const count = pairCount.value;
  const pairs: { comment: CommentDTO; favorite: FavoriteActivity }[] = [];
  for (let i = 0; i < count; i += 1) {
    const comment = comments.value[i];
    const favorite = favorites.value[i];
    if (!comment || !favorite) break;
    pairs.push({ comment, favorite });
  }
  return pairs;
});

const visibleFavorites = computed(() => {
  const count = pairCount.value;
  if (count === 0) {
    return [];
  }
  const slice = favorites.value.slice(0, count);
  const ids = slice.map((f) => `${f.user.id}-${f.movieId}-${f.favoriteAt || ''}`);
  const uniqueIds = new Set(ids);
  if (uniqueIds.size !== ids.length) {
    const seen = new Set<string>();
    return slice.filter((fav, index) => {
      const key = ids[index];
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  return slice;
});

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

const formatDate = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
};

onMounted(async () => {
  // Reset local state so revisiting the view or hot-reloads do not
  // accumulate duplicate pages of comments/favorites.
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
