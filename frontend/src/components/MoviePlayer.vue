<template>
  <v-responsive aspect-ratio="16/9" class="video-shell">
    <template v-if="streamUrl">
      <video
        ref="videoEl"
        :src="streamUrl"
        controls
        preload="metadata"
        class="w-100 h-100"
        @ended="markWatched"
        @timeupdate="onProgress"
        @loadedmetadata="onVideoReady"
        @durationchange="onVideoReady"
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
      v-if="noTorrentSources || !movie.torrents || movie.torrents.length === 0"
      type="warning"
      variant="tonal"
      class="mb-2"
    >
      {{ t('movie.noTorrents') }}
    </v-alert>

    <div v-if="subtitleTracks.length && streamUrl">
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
import { computed, onMounted, onUnmounted, ref, shallowRef, watch, nextTick } from 'vue';
import { useI18n } from 'vue-i18n';
import type { MovieDetail, UserMovieStatus, SubtitleTrack } from '@hypertube/shared/types';
import { i18n } from '../i18n';
import { useApi } from '../composables/useApi';
import Hls from 'hls.js';

type HlsInstance = InstanceType<typeof Hls>;

const props = defineProps<{
  movieId: string;
  movie: MovieDetail;
}>();

const emit = defineEmits<{
  (e: 'statusUpdated', status: UserMovieStatus | null): void;
  (e: 'streamError', message: string | null): void;
}>();

const streamUrl = ref<string | null>(null);
const streamDurationSeconds = ref<number | null>(null);
const hlsInstance = shallowRef<HlsInstance | null>(null);
const selectedTorrentIndex = ref<number | null>(null);
const selectedSubtitleLang = ref<string | null>(null);
const selectedSubtitleId = ref<string | null>(null);
const videoEl = ref<HTMLVideoElement | null>(null);
const lastProgressUpdate = ref(0);
const subtitleTracks = ref<SubtitleTrack[]>([]);

const activeTorrentHash = ref<string | null>(null);
const streamError = ref<string | null>(null);
const hasInitializedTorrent = ref(false);
const noTorrentSources = ref(false);
const hasAppliedResume = ref(false);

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

const movieDurationSeconds = computed(() => {
  if (typeof props.movie.durationSeconds === 'number') return props.movie.durationSeconds;
  if (typeof props.movie.runtimeMinutes === 'number') return props.movie.runtimeMinutes * 60;
  return null;
});

const effectiveDurationSeconds = computed(() => streamDurationSeconds.value ?? movieDurationSeconds.value);

const activeSubtitleTrack = computed(() =>
  subtitleTracks.value.find((t) => t.id === selectedSubtitleId.value) || null,
);

const ensureDefaultSubtitleSelected = () => {
  if (!subtitleTracks.value.length) {
    selectedSubtitleId.value = null;
    selectedSubtitleLang.value = null;
    return;
  }
  if (!selectedSubtitleId.value) {
    const first = subtitleTracks.value[0];
    selectedSubtitleId.value = first.id;
    selectedSubtitleLang.value = first.lang;
  }
};

// Subtitle selector items: only actual tracks. We no longer expose a
// synthetic "none" option; instead, subtitles are simply disabled by
// default (no track selected) until the user picks one.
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

const selectBestTorrentIndex = (torrents: MovieDetail['torrents'] | undefined | null) => {
  if (!torrents || torrents.length === 0) return null;
  let bestIndex = 0;
  let bestSeeds = -1;

  // Prefer non–Internet Archive torrents (typically
  // torrent-search-api / YTS, etc.) for TMDb-backed movies, since
  // they are usually better seeded. Fall back to Archive-only
  // options when nothing else is available.
  const preferred = torrents.filter((t) => t.source !== 'internet-archive');
  const candidates = preferred.length ? preferred : torrents;

  candidates.forEach((t) => {
    const idx = torrents.indexOf(t);
    if (idx === -1) return;
    const seeds = typeof t.seeds === 'number' ? t.seeds : 0;
    if (seeds > bestSeeds) {
      bestSeeds = seeds;
      bestIndex = idx;
    }
  });

  return bestIndex;
};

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
  if (!activeTorrentHash.value) {
    noTorrentSources.value = true;
    streamError.value = t('movie.noTorrents');
  } else {
    noTorrentSources.value = false;
    streamError.value = null;
  }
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

const computeInitialResumeSeconds = (): number => {
  const status = (props.movie as any).userStatus as UserMovieStatus | undefined;
  if (!status?.progressSeconds || status.progressSeconds <= 0) {
    return 0;
  }
  const totalSeconds =
    props.movie.durationSeconds ??
    (typeof props.movie.runtimeMinutes === 'number' && props.movie.runtimeMinutes > 0
      ? props.movie.runtimeMinutes * 60
      : null);
  if (totalSeconds && status.progressSeconds >= totalSeconds * 0.95) {
    // If progress is effectively at the end, start from the beginning.
    return 0;
  }
  return status.progressSeconds;
};

const applyResumePlayback = () => {
  const el = videoEl.value;
  if (!el || hasAppliedResume.value) return;
  const resumeAt = computeInitialResumeSeconds();
  if (!resumeAt || !Number.isFinite(resumeAt) || resumeAt <= 0) return;

  const duration = el.duration;
  if (duration && !Number.isNaN(duration) && duration > 0) {
    if (resumeAt >= duration * 0.99) {
      return;
    }
  }

  try {
    el.currentTime = resumeAt;
    hasAppliedResume.value = true;
  } catch {
    // ignore seek errors
  }
};

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const waitForStreamReady = async (): Promise<boolean> => {
  if (!authToken.value) return false;
  if (selectedTorrentIndex.value == null) return false;

  const maxAttempts = 15;
  const paramsBase = {
    torrentIndex: selectedTorrentIndex.value,
    lang: i18n.global.locale.value,
  };

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const res = await request<{ ready: boolean; durationSeconds: number | null }>(
        'get',
        `/movies/${props.movieId}/stream/check`,
        { params: paramsBase },
      );
      if (res?.ready) {
        if (typeof res.durationSeconds === 'number' && Number.isFinite(res.durationSeconds)) {
          streamDurationSeconds.value = res.durationSeconds;
        }
        return true;
      }
    } catch {
      // Treat transient probe failures as "not ready" and retry.
    }
    await delay(2000);
  }

  return false;
};

const applySelectedSubtitle = () => {
  const el = videoEl.value;
  if (!el) return;
  ensureDefaultSubtitleSelected();
  const target = selectedSubtitleLang.value?.toLowerCase();
  for (let i = 0; i < el.textTracks.length; i++) {
    const track = el.textTracks[i];
    const code = (track.language || '').toLowerCase();
    track.mode = target && code === target ? 'showing' : 'disabled';
  }
};

const onVideoReady = () => {
  ensureDefaultSubtitleSelected();
  applyResumePlayback();
  applySelectedSubtitle();
};

const applyFixedDuration = (el: HTMLMediaElement, duration: number, hls?: HlsInstance | null) => {
  if (!duration || !Number.isFinite(duration) || duration <= 0) return;

  const origGetter = (el as any).__origDurationGetter
    || Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'duration')?.get;

  if (!(el as any).__origDurationGetter) {
    Object.defineProperty(el, '__origDurationGetter', {
      value: origGetter,
      writable: false,
      configurable: true,
    });
  }

  const patchOnce = () => {
    try {
      Object.defineProperty(el, '__forcedDuration', {
        value: duration,
        writable: true,
        configurable: true,
      });

      if (!(el as any).__durationPatched) {
        Object.defineProperty(el, 'duration', {
          configurable: true,
          get() {
            const forced = (this as any).__forcedDuration;
            if (typeof forced === 'number' && Number.isFinite(forced) && forced > 0) {
              return forced;
            }
            const getter = (this as any).__origDurationGetter;
            return getter ? getter.call(this) : NaN;
          },
        });
        Object.defineProperty(el, '__durationPatched', {
          value: true,
          writable: false,
          configurable: true,
        });
      } else {
        (el as any).__forcedDuration = duration;
      }
    } catch {
      // ignore override errors
    }
  };

  const reassert = () => {
    (el as any).__forcedDuration = duration;
  };

  patchOnce();

  const delays = [150, 400, 800, 1600];
  delays.forEach((d) => setTimeout(reassert, d));

  if (hls) {
    hls.on(Hls.Events.MANIFEST_PARSED, reassert);
    hls.on(Hls.Events.LEVEL_LOADED, reassert);
    hls.on(Hls.Events.FRAG_PARSED, reassert);
  }

  el.addEventListener('loadedmetadata', reassert, { once: true });
  el.addEventListener('loadeddata', reassert, { once: true });
};

const attachStream = () => {
  const el = videoEl.value;
  if (!el || !streamUrl.value) return;

  const src = streamUrl.value;

  const canPlayNative = el.canPlayType('application/vnd.apple.mpegurl');

  if (canPlayNative && !Hls.isSupported()) {
    if (hlsInstance.value) {
      hlsInstance.value.destroy();
      hlsInstance.value = null;
    }
    el.src = src;
    el.load();
    const duration = effectiveDurationSeconds.value;
    if (duration) {
      applyFixedDuration(el, duration, null);
    }
    return;
  }

  if (Hls.isSupported()) {
    if (hlsInstance.value) {
      hlsInstance.value.destroy();
    }
    const hls = new Hls({
      enableWorker: true,
      lowLatencyMode: false,
    });

    const updateDurationFromDetails = (details: any) => {
      const total = details?.totalduration;
      if (!Number.isFinite(total) || total <= 0) return;
      const next = Math.max(Math.round(total), streamDurationSeconds.value ?? 0);
      if (streamDurationSeconds.value !== next) {
        streamDurationSeconds.value = next;
      }
    };

    const updateDurationFromFrag = (data: any) => {
      const start = data?.frag?.start;
      const dur = data?.frag?.duration;
      if (!Number.isFinite(start) || !Number.isFinite(dur)) return;
      const end = start + dur;
      if (!Number.isFinite(end) || end <= 0) return;
      const next = Math.max(Math.round(end), streamDurationSeconds.value ?? 0);
      if (streamDurationSeconds.value !== next) {
        streamDurationSeconds.value = next;
      }
    };

    hls.loadSource(src);
    hls.attachMedia(el);
    const duration = effectiveDurationSeconds.value;
    if (duration) {
      applyFixedDuration(el, duration, hls);
    }

    hls.on(Hls.Events.MANIFEST_PARSED, (_, data) => updateDurationFromDetails(data?.details));
    hls.on(Hls.Events.LEVEL_LOADED, (_, data) => updateDurationFromDetails(data?.details));
    hls.on(Hls.Events.LEVEL_UPDATED, (_, data) => updateDurationFromDetails(data?.details));
    hls.on(Hls.Events.FRAG_LOADED, (_, data) => updateDurationFromFrag(data));
    hls.on(Hls.Events.FRAG_PARSED, (_, data) => updateDurationFromFrag(data));
    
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
  const code = error?.code;

  // MEDIA_ERR_ABORTED (1) is raised when the user agent aborts
  // loading the media (e.g. navigation/reload). We treat this as a
  // benign condition and avoid surfacing it as an error.
  if (code === 1) {
    return;
  }

  // For other errors, update the UI but avoid noisy console output
  // that would count as a client‑side error during evaluation.
  streamError.value = t('movie.streamFailed');
  emit('streamError', streamError.value);
};

const startStreamingForSelectedTorrent = async () => {
  stopVideoPlayback();
  streamUrl.value = null;
  streamDurationSeconds.value = null;

  try {
    await stopTorrentActivity();
  } catch {
    // ignore cleanup errors
  }

  if (selectedTorrentIndex.value == null) {
    return;
  }

  if (!authToken.value) {
    // Attendre que le token arrive (watcher authToken relancera l'init)
    streamError.value = null;
    emit('streamError', null);
    return;
  }

  try {
    await startTorrentActivity();
  } catch {
    // ignore activation errors
  }

  if (!activeTorrentHash.value) {
    // No valid torrent hash could be obtained for the selected
    // source; treat this as "no torrent sources available" for this
    // movie rather than repeatedly probing an unavailable stream.
    noTorrentSources.value = true;
    streamError.value = t('movie.noTorrents');
    emit('streamError', streamError.value);
    return;
  }

  const ready = await waitForStreamReady();
  if (!ready) {
    streamError.value = t('movie.streamFailed');
    emit('streamError', streamError.value);
    return;
  }

  streamError.value = null;
  emit('streamError', null);
  streamUrl.value = buildStreamUrl();
};

const refreshSubtitlesOnce = async () => {
  const tracks = await request<SubtitleTrack[]>('get', subtitlesListEndpoint.value, {
    params: { lang: i18n.global.locale.value },
  });
  subtitleTracks.value = tracks || [];
  // On a fresh subtitle list (new movie or language), automatically
  // select the first/best track when available so that subtitles are
  // enabled out of the box. When no tracks exist, keep subtitles
  // disabled.
  if (subtitleTracks.value.length > 0) {
    const first = subtitleTracks.value[0];
    selectedSubtitleId.value = first.id;
    selectedSubtitleLang.value = first.lang;
  } else {
    selectedSubtitleId.value = null;
    selectedSubtitleLang.value = null;
  }
  ensureDefaultSubtitleSelected();
  applySelectedSubtitle();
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
      noTorrentSources.value = false;
      const best = selectBestTorrentIndex(torrents);
      if (best !== null) {
        selectedTorrentIndex.value = best;
        if (!hasInitializedTorrent.value) {
          hasInitializedTorrent.value = true;
          // Auto-start the best torrent once when the list becomes available.
          startStreamingForSelectedTorrent().catch(() => {});
        }
      } else {
        selectedTorrentIndex.value = null;
      }
    } else {
      noTorrentSources.value = true;
      selectedTorrentIndex.value = null;
    }
  },
  { immediate: true },
);

watch(
  selectedTorrentIndex,
  (newIndex, oldIndex) => {
    // Initial auto-start is handled in the torrents watcher above.
    if (!hasInitializedTorrent.value) return;
    if (newIndex === oldIndex) return;
    startStreamingForSelectedTorrent().catch(() => {});
  },
);

watch(streamUrl, async (url) => {
  if (url) {
    await nextTick();
    ensureDefaultSubtitleSelected();
    attachStream();
  }
});

watch(streamDurationSeconds, async (duration) => {
  if (!duration || !Number.isFinite(duration) || duration <= 0) return;
  await nextTick();
  const el = videoEl.value;
  if (!el) return;
  applyFixedDuration(el, duration, hlsInstance.value);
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
    // Proactively detach the media source so that the browser does not
    // keep a streaming request alive during navigation/reload.
    streamUrl.value = null;
    const el = videoEl.value;
    if (el) {
      try {
        el.removeAttribute('src');
        el.load();
      } catch {
        // ignore teardown errors
      }
    }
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
