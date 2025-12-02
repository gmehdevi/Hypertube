<template>
  <v-row>
    <v-col cols="12" md="8">
      <v-card>
        <v-responsive aspect-ratio="16/9">
          <video
            v-if="streamUrl"
            ref="videoEl"
            controls
            class="w-100 h-100"
            @ended="markWatched"
            @timeupdate="onProgress"
          >
            <source :src="streamUrl" type="video/mp4" />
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
            <span class="text-medium-emphasis">Loading stream…</span>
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
                  Details unavailable
                </template>
              </div>
              <div v-if="movie?.genres?.length" class="text-caption text-medium-emphasis mt-1">
                {{ movie.genres.join(' • ') }}
              </div>
              <div v-if="movieLanguages.length" class="text-caption text-medium-emphasis mt-1">
                Languages: {{ movieLanguages.join(', ') }}
              </div>
              <div v-if="archiveMeta" class="text-caption text-medium-emphasis mt-1">
                Source: Internet Archive
                <div v-if="archiveMeta.collections?.length">
                  Collections: {{ archiveMeta.collections.join(', ') }}
                </div>
                <div v-if="archiveMeta.downloads">
                  Downloads: {{ archiveMeta.downloads.toLocaleString() }}
                </div>
              </div>
              <div v-else-if="movie?.sourceHints?.length" class="text-caption text-medium-emphasis mt-1">
                Sources: {{ movie.sourceHints.join(', ') }}
              </div>
            </div>
            <v-chip v-if="movie?.userStatus?.watched" color="success" variant="tonal">Watched</v-chip>
          </div>
        </v-card-text>
      </v-card>
    </v-col>

    <v-col cols="12" md="4">
      <v-card>
        <v-img :src="movie?.posterUrl || fallbackPoster" height="400" cover />
        <v-card-text>
          <div class="text-subtitle-1 font-weight-medium mb-2">
            {{ movie?.title }}
          </div>
          <div class="text-body-2 text-medium-emphasis mb-4">
            {{ movie?.synopsis || 'No synopsis available.' }}
          </div>

          <div>
            <div class="text-caption text-medium-emphasis mb-2">Subtitles</div>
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
                None
              </span>
            </div>
          </div>
        </v-card-text>
      </v-card>
    </v-col>
  </v-row>

  <v-row class="mt-4">
    <v-col cols="12">
      <v-card>
        <v-card-title>Comments</v-card-title>
        <v-card-text>
          <v-list>
            <v-list-item
              v-for="comment in comments"
              :key="comment.id"
              :title="comment.author?.username || 'User'"
              :subtitle="comment.content"
            />
          </v-list>
          <v-textarea v-model="newComment" label="Add a comment" rows="2" />
          <v-btn
            color="primary"
            class="mt-2"
            :disabled="newComment.length === 0 || loading"
            @click="submitComment"
          >
            Post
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

const { request, api, loading, authToken } = useApi();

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



const submitComment = async () => {
  commentError.value = null;
  const created = await request<CommentDTO>('post', `/movies/${movieId}/comments`, {
    data: { content: newComment.value },
  });
  if (created) {
    comments.value = [created, ...comments.value];
    newComment.value = '';
  } else {
    commentError.value = 'Failed to post comment';
  }
};

const loadComments = async () => {
  const res = await request<CommentDTO[]>('get', `/movies/${movieId}/comments`);
  comments.value = res || [];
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

const loadMovie = async () => {
  const data = await request<MovieDetail>('get', `/movies/${movieId}`, {
    params: { lang: i18n.global.locale.value },
  });

  if (data) {
    movie.value = data;

    streamUrl.value = `${streamBase.value}${tokenQuery.value}`;

    if (!data.subtitleLanguages || data.subtitleLanguages.length === 0) {
      setTimeout(() => {
        refreshSubtitlesOnce().catch(() => {});
      }, 5000);
    }
  }

  await loadComments();
};

const applyStatusUpdate = (status: UserMovieStatus | null) => {
  if (status && movie.value) {
    movie.value = { ...movie.value, userStatus: status };
  }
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
});
</script>
