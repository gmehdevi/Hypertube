<template>
  <v-row>
    <v-col cols="12" md="8">
      <v-card v-if="!movieLoading && movie">
        <v-responsive aspect-ratio="16/9">
          <video
            v-if="streamUrl"
            ref="videoEl"
            controls
            class="w-100 h-100"
            @ended="markWatched"
            @timeupdate="onProgress"
            @error="handleVideoError"
            @loadstart="handleVideoLoadStart"
          >
            <source :src="streamUrl" />
            <track
              v-for="lang in movie?.subtitleLanguages || []"
              :key="lang"
              kind="subtitles"
              :src="`${subtitleBase}/${lang}`"
              :label="lang.toUpperCase()"
              :srclang="lang"
            />
            Your browser does not support the video tag.
          </video>
          <v-sheet v-else class="d-flex align-center justify-center bg-grey-lighten-3">
            <span class="text-medium-emphasis">{{ t('movie.loadingStream') }}</span>
          </v-sheet>
        </v-responsive>
        <v-card-text>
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

          <div>
            <div class="text-caption text-medium-emphasis mb-2">
              {{ t('movie.subtitlesLabel') }}
            </div>
            <div class="d-flex flex-wrap ga-2">
              <v-chip
                v-for="lang in movie?.subtitleLanguages || []"
                :key="lang"
                size="small"
                variant="outlined"
                color="primary"
              >
                {{ lang.toUpperCase() }}
              </v-chip>
              <span v-if="!movie?.subtitleLanguages?.length" class="text-medium-emphasis text-caption">
                {{ t('movie.subtitlesNone') }}
              </span>
            </div>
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
                    :src="comment.author?.avatarUrl || defaultAvatar"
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
            :disabled="newComment.length === 0 || loading"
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
import { onMounted, ref, computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import { useApi } from '../composables/useApi';
import type { CommentDTO, MovieDetail, UserMovieStatus, LanguageCode } from '@hypertube/shared/types';
import { i18n } from '../i18n';

const route = useRoute();
const movie = ref<MovieDetail | null>(null);
const newComment = ref('');
const comments = ref<CommentDTO[]>([]);
const commentError = ref<string | null>(null);
const streamUrl = ref<string | null>(null);
const videoEl = ref<HTMLVideoElement | null>(null);
const lastProgressUpdate = ref(0);
const movieLoading = ref(false);
const commentsLoading = ref(false);
const defaultAvatar = 'https://placehold.co/80x80?text=User';
const videoRetryCount = ref(0);
const maxVideoRetries = 30;

const { request, api, loading, authToken } = useApi();
const { t } = useI18n();

const movieId = route.params.id as string;
const fallbackPoster = 'https://placehold.co/400x600?text=Hypertube';

const tokenQuery = computed(() =>
  authToken.value ? `?token=${encodeURIComponent(authToken.value)}` : ''
);

const streamBase = computed(
  () => `${api.defaults.baseURL}/movies/${movieId}/stream`
);
const subtitleBase = computed(
  () => `${api.defaults.baseURL}/movies/${movieId}/subtitles`
);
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
  const codes = movie.value?.languages || [];
  const archiveLangs = movie.value?.archiveMetadata?.languages || [];
  if (!archiveLangs.length) return codes;
  const merged = [...codes];
  archiveLangs.forEach((lang) => {
    const label = String(lang) as LanguageCode;
    if (!merged.includes(label) && label.trim()) {
      merged.push(label);
    }
  });
  return merged;
});
const archiveMeta = computed(() => movie.value?.archiveMetadata || null);

const hasCastOrCrew = computed(() => {
  const m = movie.value;
  return !!(m?.directors?.length || m?.producers?.length || m?.cast?.length);
});

const isFavorite = computed(() => Boolean(movie.value?.userStatus?.favorite));



const submitComment = async () => {
  commentError.value = null;
  const created = await request<CommentDTO>('post', `/movies/${movieId}/comments`, {
    data: { content: newComment.value },
  });
  if (created) {
    comments.value = [created, ...comments.value];
    newComment.value = '';
  } else {
    commentError.value = t('movie.commentFailed');
  }
};

const loadComments = async () => {
  commentsLoading.value = true;
  const res = await request<CommentDTO[]>('get', `/movies/${movieId}/comments`);
  comments.value = res || [];
  commentsLoading.value = false;
};

const refreshSubtitlesOnce = async () => {
  const refreshed = await request<MovieDetail>('get', `/movies/${movieId}`, {
    params: { lang: i18n.global.locale.value },
  });
  if (refreshed && movie.value) {
    movie.value = {
      ...movie.value,
      ...refreshed,
      subtitleLanguages: refreshed.subtitleLanguages || [],
    };
  }
};

const handleVideoError = (event: Event) => {
  console.error('Video error:', event);
  const video = videoEl.value;
  if (!video) return;

  // Si le backend n'est pas encore prêt, retry après quelques secondes
  if (videoRetryCount.value < maxVideoRetries) {
    videoRetryCount.value++;
    console.log(`Retrying video load (attempt ${videoRetryCount.value}/${maxVideoRetries})...`);
    setTimeout(() => {
      if (video && streamUrl.value) {
        video.load(); // Force reload
      }
    }, 1000);
  }
};

const handleVideoLoadStart = () => {
  console.log('Video load started', {
    streamUrl: streamUrl.value,
    hasVideo: !!videoEl.value,
    videoSrc: videoEl.value?.currentSrc,
  });
  videoRetryCount.value = 0; // Reset retry count on successful load start
};

const waitForStreamReady = async (maxAttempts = 30): Promise<boolean> => {
  const url = `${streamBase.value}${tokenQuery.value}`;
  
  for (let i = 0; i < maxAttempts; i++) {
    try {
      console.log(`Checking if stream is ready (attempt ${i + 1}/${maxAttempts})...`);
      const response = await fetch(url, {
        method: 'HEAD',
        headers: authToken.value ? { Authorization: `Bearer ${authToken.value}` } : {},
      });
      
      if (response.ok || response.status === 206) {
        console.log('Stream is ready!');
        return true;
      }
      
      console.log(`Stream not ready yet (status ${response.status}), retrying...`);
    } catch (error) {
      console.log('Stream check failed:', error);
    }
    
    // Attendre 1 secondes avant de réessayer
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  
  console.error('Stream failed to become ready after', maxAttempts, 'attempts');
  return false;
};

const loadMovie = async () => {
  movieLoading.value = true;
  const data = await request<MovieDetail>('get', `/movies/${movieId}`, {
    params: { lang: i18n.global.locale.value },
  });

  if (data) {
    movie.value = data;

    // Ne pas définir streamUrl immédiatement - attendre que le backend soit prêt
    console.log('Waiting for stream to be ready...');
    const isReady = await waitForStreamReady();
    
    if (isReady) {
      const url = `${streamBase.value}${tokenQuery.value}`;
      console.log('Setting streamUrl:', url);
      streamUrl.value = url;
    } else {
      console.error('Could not start stream - backend not ready');
    }

    if (!data.subtitleLanguages || data.subtitleLanguages.length === 0) {
      setTimeout(() => {
        refreshSubtitlesOnce().catch(() => {});
      }, 5000);
    }
  }
  movieLoading.value = false;
};

const applyStatusUpdate = (status: UserMovieStatus | null) => {
  if (status && movie.value) {
    movie.value = { ...movie.value, userStatus: status };
  }
};

const toggleFavorite = async () => {
  const status = await request<UserMovieStatus>('patch', `/movies/${movieId}/status`, {
    data: {
      favorite: !isFavorite.value,
    },
  });
  applyStatusUpdate(status);
};

const markWatched = async () => {
  const status = await request<UserMovieStatus>('patch', `/movies/${movieId}/status`, {
    data: { watched: true },
  });
  applyStatusUpdate(status);
};

const onProgress = async (event: Event) => {
  const el = event.target as HTMLVideoElement;
  if (!el?.currentTime) return;
  if (el.currentTime - lastProgressUpdate.value < 15 && !el.ended) return;
  lastProgressUpdate.value = el.currentTime;
  const status = await request<UserMovieStatus>('patch', `/movies/${movieId}/status`, {
    data: {
      watched: el.currentTime / (el.duration || 1) > 0.9,
      progressSeconds: Math.round(el.currentTime),
    },
  });
  applyStatusUpdate(status);
};

onMounted(() => {
  loadMovie();
  loadComments();
});
</script>
