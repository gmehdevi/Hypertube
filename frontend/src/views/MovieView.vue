<template>
  <v-row>
    <v-col cols="12" md="8">
      <v-card v-if="!movieLoading && movie">
        <v-responsive aspect-ratio="16/9">
          <video
            ref="videoEl"
            controls
            class="w-100 h-100"
            @ended="markWatched"
            @timeupdate="onProgress"
            @loadedmetadata="onVideoReady"
            @error="onVideoError"
            @abort="onVideoAbort"
          >
            <source v-if="streamUrl" :src="streamUrl" type="video/mp4" />
            <track
              v-if="activeSubtitleTrack"
              :key="activeSubtitleTrack.id"
              kind="subtitles"
              :src="subtitleUrlForTrack(activeSubtitleTrack.id)"
              :label="activeSubtitleTrack.label || activeSubtitleTrack.lang.toUpperCase()"
              :srclang="activeSubtitleTrack.lang"
            />
            Your browser does not support the video tag.
          </video>
        </v-responsive>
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
            <v-alert
              v-if="!movie?.torrents || movie.torrents.length === 0"
              type="warning"
              variant="tonal"
              class="mb-2"
            >
              {{ t('movie.noTorrents') }}
            </v-alert>
            <div v-if="subtitleTracks.length">
              <div class="text-caption text-medium-emphasis mb-1">
                {{ t('movie.subtitlesLabel') }}
              </div>
              <v-select
                v-model="selectedSubtitleId"
                :items="subtitleOptions"
                item-title="label"
                item-value="value"
                label="Subtitle track"
                density="comfortable"
                hide-details
              />
            </div>
            <div v-if="torrentOptions.length > 1">
              <div class="text-caption text-medium-emphasis mb-1">
                Torrent source
              </div>
              <v-select
                v-model="selectedTorrentIndex"
                :items="torrentOptions"
                item-title="label"
                item-value="index"
                label="Torrent source"
                density="comfortable"
                hide-details
              />
            </div>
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
import { onMounted, onUnmounted, ref, computed, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import { useApi } from '../composables/useApi';
import type { CommentDTO, MovieDetail, UserMovieStatus, LanguageCode, SubtitleTrack } from '@hypertube/shared/types';
import { i18n } from '../i18n';

const route = useRoute();
const movie = ref<MovieDetail | null>(null);
const newComment = ref('');
const comments = ref<CommentDTO[]>([]);
const commentError = ref<string | null>(null);
const streamUrl = ref<string | null>(null);
const selectedTorrentIndex = ref<number | null>(null);
const selectedSubtitleLang = ref<string | null>(null);
const selectedSubtitleId = ref<string | null>(null);
const videoEl = ref<HTMLVideoElement | null>(null);
const lastProgressUpdate = ref(0);
const lastStreamUrl = ref<string | null>(null);
const isShuttingDown = ref(false);
const movieLoading = ref(false);
const commentsLoading = ref(false);
const streamError = ref<string | null>(null);
const defaultAvatar = 'https://placehold.co/80x80?text=User';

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
const subtitlesListEndpoint = computed(
  () => `/movies/${movieId}/subtitles`,
);
const subtitlesFileBase = computed(
  () => `${api.defaults.baseURL}/subtitles`,
);

const subtitleTracks = ref<SubtitleTrack[]>([]);

const subtitleUrlForTrack = (trackId: string) =>
  `${subtitlesFileBase.value}/${encodeURIComponent(trackId)}${tokenQuery.value}`;

const activeSubtitleTrack = computed(() =>
  subtitleTracks.value.find((t) => t.id === selectedSubtitleId.value) || null,
);

const subtitleOptions = computed(() => {
  return subtitleTracks.value.map((track) => ({
    value: track.id,
    label: track.label || track.lang.toUpperCase(),
  }));
});

const torrentOptions = computed(() => {
  const list = movie.value?.torrents || [];
  const withIndex = list.map((torrent, index) => ({
    ...torrent,
    index,
    label:
      torrent.source === 'internet-archive'
        ? `${torrent.name || torrent.quality || 'Unknown'} — ${torrent.source}`
        : `${torrent.name || torrent.quality || 'Unknown'} — ${torrent.source} (${
            typeof torrent.seeds === 'number' ? torrent.seeds : 0
          } seeds)`,
  }));
  withIndex.sort((a, b) => {
    const sa = typeof a.seeds === 'number' ? a.seeds : 0;
    const sb = typeof b.seeds === 'number' ? b.seeds : 0;
    return sb - sa;
  });
  return withIndex.slice(0, 10);
});

const activeTorrentHash = ref<string | null>(null);

const buildStreamUrl = () => {
  if (!authToken.value) return null;
  const params = new URLSearchParams({ token: authToken.value });
  if (selectedTorrentIndex.value != null) {
    params.set('torrentIndex', String(selectedTorrentIndex.value));
  }
  return `${streamBase.value}?${params.toString()}`;
};

const startTorrentActivity = async () => {
  if (!authToken.value) return;
  if (selectedTorrentIndex.value == null) return;
  const idx = selectedTorrentIndex.value;
  const res = await request<{ hash: string }>(
    'post',
    `/movies/${movieId}/torrent-activity`,
    {
      data: { torrentIndex: idx },
      params: { lang: i18n.global.locale.value },
    },
  );
  activeTorrentHash.value = res?.hash || null;
  if (!activeTorrentHash.value) {
    streamError.value = t('movie.torrentStartFailed');
  } else {
    streamError.value = null;
  }
};

const stopTorrentActivity = async () => {
  if (!authToken.value) return;
  if (!activeTorrentHash.value) return;
  const hash = activeTorrentHash.value;
  activeTorrentHash.value = null;
  await request(
    'delete',
    `/movies/${movieId}/torrent-activity/${encodeURIComponent(hash)}`,
  );
};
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



const commentSubmitting = ref(false);

const submitComment = async () => {
  if (!newComment.value.trim() || commentSubmitting.value) return;
  commentError.value = null;
  commentSubmitting.value = true;
  const created = await request<CommentDTO>('post', `/movies/${movieId}/comments`, {
    data: { content: newComment.value },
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
  const res = await request<CommentDTO[]>('get', `/movies/${movieId}/comments`);
  comments.value = res || [];
  commentsLoading.value = false;
};

const refreshSubtitlesOnce = async () => {
  const tracks = await request<SubtitleTrack[]>('get', subtitlesListEndpoint.value, {
    params: { lang: i18n.global.locale.value },
  });
  subtitleTracks.value = tracks || [];
  if (!selectedSubtitleId.value && subtitleTracks.value.length > 0) {
    const first = subtitleTracks.value[0];
    selectedSubtitleId.value = first.id;
    selectedSubtitleLang.value = first.lang;
  }
};

const loadMovie = async () => {
  movieLoading.value = true;
  const data = await request<MovieDetail>('get', `/movies/${movieId}`, {
    params: { lang: i18n.global.locale.value },
  });

  if (data) {
    movie.value = data;

    // Default to the best torrent source when present (highest seeds).
    if (data.torrents && data.torrents.length > 0) {
      let bestIndex = 0;
      let bestSeeds = -1;
      data.torrents.forEach((t, idx) => {
        const seeds = typeof t.seeds === 'number' ? t.seeds : 0;
        if (seeds > bestSeeds) {
          bestSeeds = seeds;
          bestIndex = idx;
        }
      });
      selectedTorrentIndex.value = bestIndex;
    } else {
      selectedTorrentIndex.value = null;
    }
    selectedSubtitleLang.value = null;
    selectedSubtitleId.value = null;

    refreshSubtitlesOnce().catch(() => {});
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

const stopVideoPlayback = () => {
  const el = videoEl.value;
  if (!el) return;
  try {
    el.pause();
    el.load();
  } catch {
    // ignore player cleanup errors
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

// Reload the video element whenever the stream URL changes so that
// switching torrent sources reliably starts the new stream.
watch(streamUrl, (url) => {
  const el = videoEl.value;
  const previous = lastStreamUrl.value;
  lastStreamUrl.value = url;

  if (!el) return;
  if (!url) {
    try {
      el.pause();
      el.load();
    } catch {
      // ignore player reset errors
    }
    return;
  }

  // On the very first stream URL assignment, avoid forcing a reload.
  // Let the browser attach the new source naturally so that the first
  // user click to play does not race with our own reset logic.
  if (previous === null) {
    return;
  }

  try {
    el.pause();
    el.load();
  } catch {
    // ignore player reload errors
  }
});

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
      progressSeconds: Math.round(el.currentTime),
    },
  });
  applyStatusUpdate(status);
};

watch(
  selectedTorrentIndex,
  async (newIndex) => {
    stopVideoPlayback();
    streamUrl.value = null;

    // No torrent selected: just stop any active torrent activity.
    if (newIndex == null) {
      try {
        await stopTorrentActivity();
      } catch {
        // ignore activity cleanup errors
      }
      return;
    }

    try {
      await stopTorrentActivity();
    } catch {
      // ignore activity cleanup errors
    }

    try {
      await startTorrentActivity();
    } catch {
      // ignore activation errors; streaming may still work via backend fallback
    }

    streamUrl.value = buildStreamUrl();
  },
);

const applySelectedSubtitle = () => {
  const el = videoEl.value;
  if (!el) return;
  const target = selectedSubtitleLang.value?.toLowerCase();
  for (let i = 0; i < el.textTracks.length; i++) {
    const track = el.textTracks[i];
    const code = (track.language || '').toLowerCase();
    track.mode = target && code === target ? 'showing' : 'disabled';
  }
};

const onVideoReady = () => {
  applySelectedSubtitle();
};

const onVideoError = (event: Event) => {
  if (isShuttingDown.value) {
    // Ignore errors triggered while the component is being torn down
    // (e.g. navigation away, route change). In those cases, any media
    // pipeline aborts are expected and should not surface as warnings.
    return;
  }
  const el = event.target as HTMLVideoElement | null;
  const src = el?.currentSrc || streamUrl.value || '(none)';
  const error = el?.error;
  // eslint-disable-next-line no-console
  console.error('MovieView: video error', {
    src,
    networkState: el?.networkState,
    readyState: el?.readyState,
    errorCode: error?.code,
    errorMessage: error?.message,
  });
  streamError.value = t('movie.streamFailed');
};

const onVideoAbort = (event: Event) => {
  const el = event.target as HTMLVideoElement | null;
  const src = el?.currentSrc || streamUrl.value || '(none)';
  // eslint-disable-next-line no-console
  console.debug('MovieView: video abort', {
    src,
    networkState: el?.networkState,
    readyState: el?.readyState,
  });
  // Treat abort as a benign condition most of the time (e.g. when
  // navigating away or switching torrents) and do not surface a user‑
  // facing error here.
};

watch(selectedSubtitleId, () => {
  if (!selectedSubtitleId.value) {
    selectedSubtitleLang.value = null;
    applySelectedSubtitle();
    return;
  }
  const track = subtitleTracks.value.find((t) => t.id === selectedSubtitleId.value);
  selectedSubtitleLang.value = track?.lang || null;
  applySelectedSubtitle();
});

onMounted(() => {
  loadMovie();
  loadComments();
  const beforeUnload = () => {
    isShuttingDown.value = true;
    stopVideoPlayback();
    // Best-effort attempt; network may be cut early.
    stopTorrentActivity().catch(() => {});
  };
  window.addEventListener('beforeunload', beforeUnload);
  onUnmounted(() => {
    isShuttingDown.value = true;
    stopVideoPlayback();
    window.removeEventListener('beforeunload', beforeUnload);
    stopTorrentActivity().catch(() => {});
  });
});

// When the UI language changes, refetch the movie details and
// subtitle tracks so that titles, synopsis, cast labels, torrents and
// available subtitles reflect the newly selected locale.
watch(
  () => i18n.global.locale.value,
  () => {
    loadMovie();
  },
);

// Locally suppress benign unhandled promise rejections from media
// playback (Firefox reports "The fetching process for the media
// resource was aborted by the user agent" when navigating away while
// a <video> is loading). This is scoped to the movie view so it
// doesn't affect the rest of the app.
let mediaAbortHandler: ((event: PromiseRejectionEvent) => void) | null = null;

onMounted(() => {
  mediaAbortHandler = (event: PromiseRejectionEvent) => {
    const reason = event.reason as any;
    if (reason instanceof DOMException) {
      const msg = typeof reason.message === 'string' ? reason.message : '';
      const name = reason.name || '';
      // Firefox reports "The fetching process for the media resource
      // was aborted by the user agent" when a play() promise is
      // rejected because loading was interrupted (e.g. fast
      // navigation, source switch). With privacy.resistFingerprinting
      // enabled the message may be blank, but the DOMException name
      // is typically "AbortError". Treat both forms as benign and
      // suppress the unhandled rejection noise.
      if (
        msg.includes('The fetching process for the media resource was aborted') ||
        name === 'AbortError'
      ) {
        event.preventDefault();
      }
    }
  };
  window.addEventListener('unhandledrejection', mediaAbortHandler);
});

onUnmounted(() => {
  if (mediaAbortHandler) {
    window.removeEventListener('unhandledrejection', mediaAbortHandler);
    mediaAbortHandler = null;
  }
});
</script>
