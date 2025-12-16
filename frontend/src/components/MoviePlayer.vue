<template>
  <v-responsive aspect-ratio="16/9" class="video-shell">
    <template v-if="streamUrl">
      <video
        ref="videoEl"
        controls
        class="w-100 h-100"
        @ended="markWatched"
        @timeupdate="onProgress"
        @loadedmetadata="onVideoReady"
        @error="onVideoError"
      >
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
    </template>
    <template v-else>
      <div class="d-flex align-center justify-center w-100 h-100 text-medium-emphasis">
        {{ t('movie.loadingStream') }}
      </div>
    </template>
  </v-responsive>

  <div class="mt-3 d-flex flex-column ga-2">
    <v-alert
      v-if="!movie.torrents || movie.torrents.length === 0"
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
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch, nextTick } from 'vue';
import { useI18n } from 'vue-i18n';
import type { MovieDetail, UserMovieStatus, SubtitleTrack } from '@hypertube/shared/types';
import { i18n } from '../i18n';
import { useApi } from '../composables/useApi';
import Hls from 'hls.js';

const props = defineProps<{
  movieId: string;
  movie: MovieDetail;
}>();

const emit = defineEmits<{
  (e: 'statusUpdated', status: UserMovieStatus | null): void;
  (e: 'streamError', message: string | null): void;
}>();

const streamUrl = ref<string | null>(null);
const hlsInstance = ref<Hls | null>(null);
const selectedTorrentIndex = ref<number | null>(null);
const selectedSubtitleLang = ref<string | null>(null);
const selectedSubtitleId = ref<string | null>(null);
const videoEl = ref<HTMLVideoElement | null>(null);
const lastProgressUpdate = ref(0);
const subtitleTracks = ref<SubtitleTrack[]>([]);

const activeTorrentHash = ref<string | null>(null);
const streamError = ref<string | null>(null);

const { request, api, authToken } = useApi();
const { t } = useI18n();

const tokenQuery = computed(() =>
  authToken.value ? `?token=${encodeURIComponent(authToken.value)}` : '',
);

const streamBase = computed(
  () => `${api.defaults.baseURL}/movies/${props.movieId}/stream`,
);

const subtitlesListEndpoint = computed(
  () => `/movies/${props.movieId}/subtitles`,
);

const subtitlesFileBase = computed(
  () => `${api.defaults.baseURL}/subtitles`,
);

const subtitleUrlForTrack = (trackId: string) =>
  `${subtitlesFileBase.value}/${encodeURIComponent(trackId)}${tokenQuery.value}`;

const activeSubtitleTrack = computed(() =>
  subtitleTracks.value.find((t) => t.id === selectedSubtitleId.value) || null,
);

const subtitleOptions = computed(() =>
  subtitleTracks.value.map((track) => ({
    value: track.id,
    label: track.label || track.lang.toUpperCase(),
  })),
);

const torrentOptions = computed(() => {
  const list = props.movie.torrents || [];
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

const buildStreamUrl = () => {
  if (!authToken.value) return null;
  const params = new URLSearchParams({ token: authToken.value });
  if (selectedTorrentIndex.value != null) {
    params.set('torrentIndex', String(selectedTorrentIndex.value));
  }
  return `${streamBase.value}.m3u8?${params.toString()}`;
};

const startTorrentActivity = async () => {
  if (!authToken.value) return;
  if (selectedTorrentIndex.value == null) return;
  const idx = selectedTorrentIndex.value;
  const res = await request<{ hash: string }>(
    'post',
    `/movies/${props.movieId}/torrent-activity`,
    {
      data: { torrentIndex: idx },
      params: { lang: i18n.global.locale.value },
    },
  );
  activeTorrentHash.value = res?.hash || null;
  streamError.value = activeTorrentHash.value ? null : t('movie.torrentStartFailed');
  emit('streamError', streamError.value);
};

const stopTorrentActivity = async () => {
  if (!authToken.value) return;
  if (!activeTorrentHash.value) return;
  const hash = activeTorrentHash.value;
  activeTorrentHash.value = null;
  await request(
    'delete',
    `/movies/${props.movieId}/torrent-activity/${encodeURIComponent(hash)}`,
  );
};

const stopVideoPlayback = () => {
  const el = videoEl.value;
  if (!el) return;
  try {
    el.pause();
  } catch {
    // ignore cleanup errors
  }

  if (hlsInstance.value) {
    hlsInstance.value.destroy();
    hlsInstance.value = null;
  }

  try {
    el.removeAttribute('src');
    el.load();
  } catch {
    // ignore cleanup errors
  }
};

const applyStatusUpdate = (status: UserMovieStatus | null) => {
  emit('statusUpdated', status);
};

const markWatched = async () => {
  const status = await request<UserMovieStatus>('patch', `/movies/${props.movieId}/status`, {
    data: { watched: true },
  });
  applyStatusUpdate(status);
};

const onProgress = async (event: Event) => {
  const el = event.target as HTMLVideoElement;
  if (!el?.currentTime) return;
  if (el.currentTime - lastProgressUpdate.value < 15 && !el.ended) return;
  lastProgressUpdate.value = el.currentTime;
  const status = await request<UserMovieStatus>('patch', `/movies/${props.movieId}/status`, {
    data: {
      progressSeconds: Math.round(el.currentTime),
    },
  });
  applyStatusUpdate(status);
};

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

const attachStream = () => {
  const el = videoEl.value;
  if (!el || !streamUrl.value) return;

  const src = streamUrl.value;

  if (el.canPlayType('application/vnd.apple.mpegurl')) {
    if (hlsInstance.value) {
      hlsInstance.value.destroy();
      hlsInstance.value = null;
    }
    el.src = src;
    el.load();
    return;
  }

  if (Hls.isSupported()) {
    if (hlsInstance.value) {
      hlsInstance.value.destroy();
    }
    const hls = new Hls({ lowLatencyMode: true, enableWorker: true });
    hls.loadSource(src);
    hls.attachMedia(el);
    hls.on(Hls.Events.ERROR, (_, data) => {
      if (data?.fatal) {
        streamError.value = t('movie.streamFailed');
        emit('streamError', streamError.value);
      }
    });
    hlsInstance.value = hls;
    return;
  }

  streamError.value = t('movie.streamFailed');
  emit('streamError', streamError.value);
};

const onVideoError = (event: Event) => {
  const el = event.target as HTMLVideoElement | null;
  const src = el?.currentSrc || streamUrl.value || '(none)';
  const error = el?.error;
  // eslint-disable-next-line no-console
  console.error('MoviePlayer: video error', {
    src,
    networkState: el?.networkState,
    readyState: el?.readyState,
    errorCode: error?.code,
    errorMessage: error?.message,
  });
  streamError.value = t('movie.streamFailed');
  emit('streamError', streamError.value);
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

watch(
  () => props.movie.torrents,
  (torrents) => {
    if (torrents && torrents.length > 0) {
      let bestIndex = 0;
      let bestSeeds = -1;
      torrents.forEach((t, idx) => {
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
  },
  { immediate: true },
);

watch(
  selectedTorrentIndex,
  async (newIndex) => {
    stopVideoPlayback();
    streamUrl.value = null;

    if (newIndex == null) {
      try {
        await stopTorrentActivity();
      } catch {
        // ignore cleanup errors
      }
      return;
    }

    try {
      await stopTorrentActivity();
    } catch {
      // ignore cleanup errors
    }

    try {
      await startTorrentActivity();
    } catch {
      // ignore activation errors
    }

    streamUrl.value = buildStreamUrl();
  },
);

watch(streamUrl, async (url) => {
  if (url) {
    await nextTick();
    attachStream();
  }
});

// Si le token arrive après le choix du torrent, relancer l'init du stream HLS
watch(authToken, async (token) => {
  if (!token) return;
  if (selectedTorrentIndex.value == null) return;

  // Si aucune URL active, relance la création et l'attachement
  if (!streamUrl.value) {
    try {
      await stopTorrentActivity();
    } catch {
      // ignore
    }
    try {
      await startTorrentActivity();
    } catch {
      // ignore
    }
    streamUrl.value = buildStreamUrl();
    if (streamUrl.value) {
      await nextTick();
      attachStream();
    }
  }
});

onMounted(() => {
  refreshSubtitlesOnce().catch(() => {});
  const beforeUnload = () => {
    stopVideoPlayback();
    stopTorrentActivity().catch(() => {});
  };
  window.addEventListener('beforeunload', beforeUnload);
  onUnmounted(() => {
    stopVideoPlayback();
    window.removeEventListener('beforeunload', beforeUnload);
    stopTorrentActivity().catch(() => {});
  });
});
</script>

<style scoped>
.video-shell {
  min-height: 400px;
}
</style>
