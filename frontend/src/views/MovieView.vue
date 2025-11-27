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
              <div class="text-caption text-medium-emphasis">
                {{ movie?.year || '—' }} • Rating: {{ movie?.rating ?? '—' }} •
                Length: {{ movie?.runtimeMinutes ? movie.runtimeMinutes + ' min' : '—' }}
              </div>
            </div>
            <v-chip v-if="movie?.watched" color="success" variant="tonal">Watched</v-chip>
          </div>
        </v-card-text>
      </v-card>

      <v-card class="mt-4">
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
          <v-btn color="primary" class="mt-2" :disabled="newComment.length === 0 || loading" @click="submitComment">
            Post
          </v-btn>
          <v-alert v-if="commentError" class="mt-2" type="error" density="compact" variant="tonal">
            {{ commentError }}
          </v-alert>
        </v-card-text>
      </v-card>
    </v-col>

    <v-col cols="12" md="4">
      <v-card>
        <v-img :src="movie?.posterUrl || fallbackPoster" height="400" cover />
        <v-card-text>
          <div class="text-subtitle-1 font-weight-medium">{{ movie?.title }}</div>
          <div class="text-body-2 text-medium-emphasis">{{ movie?.synopsis || 'No synopsis available.' }}</div>
          <div class="mt-4">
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
              <span v-if="!movie?.subtitleLanguages?.length" class="text-medium-emphasis text-caption">None</span>
            </div>
          </div>
        </v-card-text>
      </v-card>
    </v-col>
  </v-row>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { useApi } from '../composables/useApi';
import type { MovieDetail } from '@hypertube/shared/types';
import { i18n } from '../i18n';

const route = useRoute();
const movie = ref<MovieDetail | null>(null);
const newComment = ref('');
const comments = ref<any[]>([]);
const commentError = ref<string | null>(null);
const streamUrl = ref<string | null>(null);
const videoEl = ref<HTMLVideoElement | null>(null);
const lastProgressUpdate = ref(0);
const { request, api, loading, authToken } = useApi();

const movieId = route.params.id as string;
const subtitleBase = `${api.defaults.baseURL}/movies/${movieId}/subtitles`;
const fallbackPoster = 'https://placehold.co/400x600?text=Hypertube';

const submitComment = async () => {
  commentError.value = null;
  const created = await request<any>('post', `/movies/${movieId}/comments`, {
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
  const res = await request<any[]>('get', `/movies/${movieId}/comments`);
  comments.value = res || [];
};

const loadMovie = async () => {
  const data = await request<MovieDetail>('get', `/movies/${movieId}`, {
    params: { lang: i18n.global.locale.value },
  });
  if (data) {
    movie.value = data;
    console.log('Available subtitles for movie', movieId, data.subtitleLanguages || []);
    const tokenParam = authToken.value ? `?token=${authToken.value}` : '';
    streamUrl.value = `${api.defaults.baseURL}/movies/${movieId}/stream${tokenParam}`;
  }
  await loadComments();
};

const markWatched = async () => {
  await request('patch', `/movies/${movieId}/status`, { data: { watched: true } });
  if (movie.value) {
    (movie.value as any).watched = true;
  }
};

const onProgress = async (event: Event) => {
  const el = event.target as HTMLVideoElement;
  if (!el?.currentTime) return;
  if (el.currentTime - lastProgressUpdate.value < 15 && !el.ended) return;
  lastProgressUpdate.value = el.currentTime;
  await request('patch', `/movies/${movieId}/status`, {
    data: {
      watched: el.currentTime / (el.duration || 1) > 0.9,
      progressSeconds: Math.round(el.currentTime),
    },
  });
};

onMounted(() => {
  loadMovie();
});
</script>
