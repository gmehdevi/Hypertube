<template>
  <v-row>
    <v-col cols="12" md="8">
      <v-card v-if="!movieLoading && movie">
        <MoviePlayer
          :key="movieId"
          :movie-id="movieId"
          :movie="movie"
          @statusUpdated="applyStatusUpdate"
          @streamError="streamError = $event"
        />
        <v-card-text class="pb-0">
          <div class="d-flex justify-space-between align-center">
            <div>
              <h1 class="text-h5 mb-1">{{ movie?.title }}</h1>
              <div v-if="movie?.originalTitle && movie.originalTitle !== movie.title"
                   class="text-caption text-medium-emphasis mb-1">
                ({{ movie.originalTitle }})
              </div>
              <div class="text-caption text-medium-emphasis">
                <template v-if="movieMetaParts.length">
                  {{ movieMetaParts.join(' • ') }}
                </template>
                <template v-else>
                  {{ t('movie.detailsUnavailable') }}
                </template>
              </div>
              <div v-if="movie?.genres?.length" class="text-caption text-medium-emphasis mt-1">
                {{ movie.genres.join(' • ') }}
              </div>
              <div v-if="movieLanguages.length" class="text-caption text-medium-emphasis mt-1">
                {{ t('movie.languagesLabel') }}: {{ movieLanguages.join(', ') }}
              </div>
              <div v-if="archiveMeta" class="text-caption text-medium-emphasis mt-1">
                {{ t('movie.sourceArchive') }}
                <div v-if="archiveMeta.collections?.length">
                  {{ t('movie.collectionsLabel') }}: {{ archiveMeta.collections.join(', ') }}
                </div>
                <div v-if="archiveMeta.downloads">
                  {{ t('movie.downloadsLabel') }}: {{ archiveMeta.downloads.toLocaleString() }}
                </div>
              </div>
              <div v-else-if="movie?.sourceHints?.length" class="text-caption text-medium-emphasis mt-1">
                Sources: {{ movie.sourceHints.join(', ') }}
              </div>
            </div>
            <v-chip v-if="movie?.userStatus?.watched" color="success" variant="tonal">
              {{ t('movie.watched') }}
            </v-chip>
          </div>
          <div class="mt-3 d-flex flex-column ga-2">
          </div>
        </v-card-text>
      </v-card>
      <v-skeleton-loader
        v-else
        type="image, article"
        class="mb-4"
      />
    </v-col>

    <v-col cols="12" md="4">
      <v-card v-if="!movieLoading && movie">
        <v-img :src="movie?.posterUrl || fallbackPoster" height="400" cover />
        <v-card-text>
          <div class="text-subtitle-1 font-weight-medium mb-2">
            {{ movie?.title }}
          </div>
          <div class="text-body-2 text-medium-emphasis mb-4">
            {{ movie?.synopsis || t('movie.noSynopsis') }}
          </div>

          <div class="mt-4 d-flex justify-space-between align-center">
            <div v-if="hasCastOrCrew">
              <div class="text-subtitle-2 font-weight-medium mb-1">
                {{ t('movie.castAndCrew') }}
              </div>
              <div class="text-caption text-medium-emphasis">
                <div v-if="movie?.directors?.length">
                  <strong>{{ t('movie.directors') }}:</strong> {{ movie.directors.join(', ') }}
                </div>
                <div v-if="movie?.producers?.length">
                  <strong>{{ t('movie.producers') }}:</strong> {{ movie.producers.join(', ') }}
                </div>
                <div v-if="movie?.cast?.length">
                  <strong>{{ t('movie.mainCast') }}:</strong>
                  {{ movie.cast.map((c) => (c.role ? `${c.name} (${c.role})` : c.name)).join(', ') }}
                </div>
              </div>
            </div>
            <v-btn
              size="small"
              variant="outlined"
              color="primary"
              @click="toggleFavorite"
            >
              <v-icon
                start
                :icon="isFavorite ? 'mdi-heart' : 'mdi-heart-outline'"
              />
              <span>{{ isFavorite ? t('movie.favorited') : t('movie.favorite') }}</span>
            </v-btn>
          </div>
        </v-card-text>
      </v-card>
      <v-skeleton-loader
        v-else
        type="image, list-item-two-line"
        class="mb-4"
        height="400"
      />
    </v-col>
  </v-row>

  <v-row class="mt-4">
    <v-col cols="12">
      <v-card>
        <v-card-title>{{ t('movie.comments') }}</v-card-title>
        <v-card-text>
          <v-alert
            v-if="streamError"
            type="warning"
            variant="tonal"
            class="mb-4"
          >
            {{ streamError }}
          </v-alert>
          <v-skeleton-loader
            v-if="commentsLoading"
            type="list-item-two-line"
            class="mb-2"
          />
          <v-list v-else>
            <v-list-item
              v-for="comment in comments"
              :key="comment.id"
            >
              <template #prepend>
                <v-avatar size="40">
                  <v-img
                    :src="avatarSrc(comment.author?.avatarUrl)"
                    alt="avatar"
                  />
                </v-avatar>
              </template>
              <v-list-item-title>
                <RouterLink
                  v-if="comment.author?.id"
                  :to="`/users/${comment.author.id}`"
                  class="text-decoration-none font-weight-medium"
                >
                  {{ comment.author.username || 'User' }}
                </RouterLink>
                <span v-else class="font-weight-medium">
                  {{ comment.author?.username || 'User' }}
                </span>
              </v-list-item-title>
              <v-list-item-subtitle>
                {{ comment.content }}
              </v-list-item-subtitle>
            </v-list-item>
          </v-list>
          <v-textarea v-model="newComment" :label="t('movie.addComment')" rows="2" />
          <v-btn
            color="primary"
            class="mt-2"
            :disabled="newComment.length === 0 || commentSubmitting"
            :loading="commentSubmitting"
            @click="submitComment"
          >
            {{ t('movie.postComment') }}
          </v-btn>
          <v-alert
            v-if="commentError"
            class="mt-2"
            type="error"
            density="compact"
            variant="tonal"
          >
            {{ commentError }}
          </v-alert>
        </v-card-text>
      </v-card>
    </v-col>
  </v-row>
</template>


<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import { useApi } from '../composables/useApi';
import { avatarSrc } from '../utils/avatar';
import type { CommentDTO, MovieDetail, UserMovieStatus } from '@hypertube/shared/types';
import { i18n } from '../i18n';
import MoviePlayer from '../components/MoviePlayer.vue';

const route = useRoute();
const movie = ref<MovieDetail | null>(null);
const newComment = ref('');
const comments = ref<CommentDTO[]>([]);
const commentError = ref<string | null>(null);
const movieLoading = ref(false);
const commentsLoading = ref(false);
const streamError = ref<string | null>(null);

const { request } = useApi();
const { t } = useI18n();

const movieId = computed(() => route.params.id as string);
const fallbackPoster = 'https://placehold.co/400x600?text=Hypertube';

const movieMetaParts = computed(() => {
  const parts: string[] = [];
  if (movie.value?.year) {
    parts.push(String(movie.value.year));
  }
  if (typeof movie.value?.rating === 'number') {
    parts.push(`Rating: ${movie.value.rating.toFixed(1)}`);
  } else if (movie.value?.rating) {
    parts.push(`Rating: ${movie.value.rating}`);
  }
  const runtimeMinutes =
    movie.value?.runtimeMinutes ??
    (movie.value?.durationSeconds
      ? Math.round(movie.value.durationSeconds / 60)
      : undefined);
  if (runtimeMinutes) {
    parts.push(`Length: ${runtimeMinutes} min`);
  }
  return parts;
});

const movieLanguages = computed(() => {
  return movie.value?.languages || [];
});
const archiveMeta = computed(() => movie.value?.archiveMetadata || null);

const hasCastOrCrew = computed(() => {
  const m = movie.value;
  return !!(m?.directors?.length || m?.producers?.length || m?.cast?.length);
});

const isFavorite = computed(() => Boolean(movie.value?.userStatus?.favorite));



const commentSubmitting = ref(false);

const submitComment = async () => {
  if (!newComment.value.trim() || commentSubmitting.value) return;
  commentError.value = null;
  commentSubmitting.value = true;
  const created = await request<CommentDTO>('post', `/movies/${movieId.value}/comments`, {
    data: { comment: newComment.value },
  });
  commentSubmitting.value = false;
  if (created) {
    comments.value = [created, ...comments.value];
    newComment.value = '';
  } else {
    commentError.value = t('movie.commentFailed');
  }
};

const loadComments = async () => {
  commentsLoading.value = true;
  const res = await request<CommentDTO[]>('get', `/movies/${movieId.value}/comments`);
  comments.value = res || [];
  commentsLoading.value = false;
};

const loadMovie = async () => {
  movieLoading.value = true;
  const data = await request<MovieDetail>('get', `/movies/${movieId.value}`, {
    params: { lang: i18n.global.locale.value },
  });

  if (data) {
    movie.value = data;
  } else {
    streamError.value = t('movie.loadFailed');
  }
  movieLoading.value = false;
};

const applyStatusUpdate = (status: UserMovieStatus | null) => {
  if (status && movie.value) {
    movie.value = { ...movie.value, userStatus: status };
  }
};

const toggleFavorite = async () => {
  const status = await request<UserMovieStatus>('patch', `/movies/${movieId.value}/status`, {
    data: {
      favorite: !isFavorite.value,
    },
  });
  applyStatusUpdate(status);
};

watch(
  () => movieId.value,
  () => {
    loadMovie();
    loadComments();
  },
  { immediate: true },
);

watch(
  () => i18n.global.locale.value,
  () => {
    loadMovie();
  },
);
</script>
