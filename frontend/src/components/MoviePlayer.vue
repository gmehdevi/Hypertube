<template>
  <v-responsive aspect-ratio="16/9" class="video-shell">
    <template v-if="streamUrl">
      <video
        ref="videoEl"
        :src="streamUrl"
        controls
        preload="auto"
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
import { computed, onMounted, onUnmounted, ref, watch, nextTick } from 'vue';
import { useI18n } from 'vue-i18n';
import type { MovieDetail, UserMovieStatus, SubtitleTrack } from '@hypertube/shared/types';
import { i18n } from '../i18n';
import { useApi } from '../composables/useApi';

const props = defineProps<{
  movieId: string;
  movie: MovieDetail;
}>();

const emit = defineEmits<{
  (e: 'statusUpdated', status: UserMovieStatus | null): void;
  (e: 'streamError', message: string | null): void;
}>();

const streamUrl = ref<string | null>(null);
const selectedTorrentIndex = ref<number | null>(null);
const selectedSubtitleLang = ref<string | null>(null);
const selectedSubtitleId = ref<string | null>(null);
const videoEl = ref<HTMLVideoElement | null>(null);
const lastProgressUpdate = ref(0);
const subtitleTracks = ref<SubtitleTrack[]>([]);
const availableBytes = ref<number>(0);
const totalBytes = ref<number>(0);
const availableDuration = ref<number>(0);
let progressPollInterval: number | null = null;
let streamRetryCount = 0;
let streamRetryTimeout: number | null = null;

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

  // Prefer non–Internet Archive torrents (typically
  // torrent-search-api / YTS, etc.) for TMDb-backed movies, since
  // they are usually better seeded. Fall back to Archive-only
  // options when nothing else is available.
  const preferred = torrents.filter((t) => t.source !== 'internet-archive');
  const candidates = preferred.length ? preferred : torrents;

  let bestIndex = 0;
  let bestScore = -Infinity;

  candidates.forEach((t) => {
    const idx = torrents.indexOf(t);
    if (idx === -1) return;
    
    const seeds = typeof t.seeds === 'number' ? t.seeds : 0;
    const peers = typeof t.peers === 'number' ? t.peers : 0;
    
    // Require minimum health
    if (seeds + peers < 1) return;
    
    // Quality preference: 1080p > 720p > 2160p > 480p > others
    const quality = t.quality || '';
    let qualityScore = 0;
    if (quality.includes('1080')) qualityScore = 50;
    else if (quality.includes('720')) qualityScore = 40;
    else if (quality.includes('2160') || quality.includes('4K')) qualityScore = 30;
    else if (quality.includes('480')) qualityScore = 20;
    
    // Health score: prioritize seeders but consider peer ratio
    const seederRatio = peers > 0 ? seeds / peers : seeds;
    const healthScore = Math.min(seeds, 50) + Math.min(seederRatio * 5, 10);
    
    // Size penalty: penalize very large files (>10GB)
    const sizeBytes = typeof t.sizeBytes === 'number' ? t.sizeBytes : 0;
    const sizeGB = sizeBytes / (1024 * 1024 * 1024);
    const sizePenalty = sizeGB > 10 ? Math.max(0, 20 - (sizeGB - 10) * 2) : 20;
    
    // Composite score
    const score = qualityScore + healthScore + sizePenalty;
    
    if (score > bestScore) {
      bestScore = score;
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
  return `${streamBase.value}?${params.toString()}`;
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

let progressUpdateController: AbortController | null = null;

const onProgress = async (event: Event) => {
  const el = event.target as HTMLVideoElement;
  if (!el?.currentTime) return;
  if (el.currentTime - lastProgressUpdate.value < 15 && !el.ended) return;
  lastProgressUpdate.value = el.currentTime;
  
  // Cancel previous request if still pending
  if (progressUpdateController) {
    progressUpdateController.abort();
  }
  progressUpdateController = new AbortController();
  
  try {
    const status = await request<UserMovieStatus>('patch', `/movies/${props.movieId}/status`, {
      data: {
        progressSeconds: Math.round(el.currentTime),
      },
      // TODO: Add AbortSignal support to request utility
    });
    applyStatusUpdate(status);
    progressUpdateController = null;
  } catch (err: any) {
    if (err.name === 'AbortError') {
      // Request was cancelled, ignore
      return;
    }
    // Re-throw non-abort errors
    throw err;
  }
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
    if (resumeAt >= duration * 0.95) {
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

  const maxAttempts = 12;
  const paramsBase = {
    torrentIndex: selectedTorrentIndex.value,
    lang: i18n.global.locale.value,
  };

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const res = await request<{ ready: boolean }>(
        'get',
        `/movies/${props.movieId}/stream/check`,
        { params: paramsBase },
      );
      if (res?.ready) {
        return true;
      }
    } catch {
      // Treat transient probe failures as "not ready" and retry.
    }
    
    // Exponential backoff: 500ms, 1s, 2s, 4s, 8s, 8s, ...
    const delayMs = Math.min(500 * Math.pow(2, attempt), 8000);
    await delay(delayMs);
  }

  return false;
};

const applySelectedSubtitle = () => {
  const el = videoEl.value;
  if (!el) return;
  ensureDefaultSubtitleSelected();
  
  const applyTracks = () => {
    const target = selectedSubtitleLang.value?.toLowerCase();
    for (let i = 0; i < el.textTracks.length; i++) {
      const track = el.textTracks[i];
      const code = (track.language || '').toLowerCase();
      track.mode = target && code === target ? 'showing' : 'disabled';
    }
  };
  
  // Apply immediately if tracks are ready, otherwise wait for loadeddata
  if (el.readyState >= 2) {
    applyTracks();
  } else {
    const handleLoaded = () => {
      el.removeEventListener('loadeddata', handleLoaded);
      applyTracks();
    };
    el.addEventListener('loadeddata', handleLoaded);
  }
};

const onVideoReady = () => {
  ensureDefaultSubtitleSelected();
  applyResumePlayback();
  applySelectedSubtitle();
};

const applyFixedDuration = (el: HTMLVideoElement, duration: number) => {
  if (!duration || !Number.isFinite(duration) || duration <= 0) return;

  const setDuration = () => {
    if (el.duration !== duration) {
      try {
        Object.defineProperty(el, 'duration', {
          get: () => duration,
          configurable: true,
        });
      } catch {
        // ignore
      }
    }
  };

  el.addEventListener('loadedmetadata', setDuration);
  el.addEventListener('durationchange', setDuration);
  setTimeout(setDuration, 500);
};

const attachStream = () => {
  const el = videoEl.value;
  if (!el || !streamUrl.value) return;

  // Reset retry counter on new stream
  streamRetryCount = 0;
  if (streamRetryTimeout) {
    clearTimeout(streamRetryTimeout);
    streamRetryTimeout = null;
  }

  // Simple direct streaming - let the browser handle everything
  el.src = streamUrl.value;
  el.load();
  
  // Fetch available bytes from headers
  fetch(streamUrl.value, { method: 'HEAD' })
    .then(response => {
      const availableBytesHeader = response.headers.get('X-Available-Bytes');
      const contentLengthHeader = response.headers.get('Content-Length');
      
      if (availableBytesHeader) {
        availableBytes.value = parseInt(availableBytesHeader, 10);
      }
      if (contentLengthHeader) {
        totalBytes.value = parseInt(contentLengthHeader, 10);
      }
      
      updateAvailableDuration();
      startProgressPolling();
    })
    .catch(() => {
      // Ignore HEAD request errors
    });
  
  const duration = movieDurationSeconds.value;
  if (duration) {
    applyFixedDuration(el, duration);
  }
  
  // Intercept seeking to prevent seeking beyond downloaded content
  el.addEventListener('seeking', handleSeeking);
};

const updateAvailableDuration = () => {
  const el = videoEl.value;
  if (!el || !totalBytes.value || totalBytes.value === 0) return;
  
  const totalDuration = movieDurationSeconds.value || el.duration;
  if (!totalDuration || !isFinite(totalDuration)) return;
  
  // Calculate available duration based on byte ratio
  const ratio = availableBytes.value / totalBytes.value;
  availableDuration.value = totalDuration * ratio;
};

const handleSeeking = (event: Event) => {
  const el = event.target as HTMLVideoElement;
  if (!el) return;
  
  // If user tries to seek beyond available content, clamp to available
  if (availableDuration.value > 0 && el.currentTime > availableDuration.value) {
    console.warn(`[MoviePlayer] Seeking to ${el.currentTime}s clamped to available ${availableDuration.value.toFixed(1)}s`);
    el.currentTime = Math.max(0, availableDuration.value - 5); // 5s buffer
  }
};

const startProgressPolling = () => {
  // Clear any existing interval
  if (progressPollInterval) {
    clearInterval(progressPollInterval);
  }
  
  // Poll every 3 seconds to update available bytes
  progressPollInterval = window.setInterval(() => {
    if (!streamUrl.value) {
      if (progressPollInterval) {
        clearInterval(progressPollInterval);
        progressPollInterval = null;
      }
      return;
    }
    
    fetch(streamUrl.value, { method: 'HEAD' })
      .then(response => {
        const availableBytesHeader = response.headers.get('X-Available-Bytes');
        if (availableBytesHeader) {
          const newAvailable = parseInt(availableBytesHeader, 10);
          if (newAvailable > availableBytes.value) {
            availableBytes.value = newAvailable;
            updateAvailableDuration();
            
            // If download is complete, stop polling
            if (totalBytes.value > 0 && availableBytes.value >= totalBytes.value) {
              if (progressPollInterval) {
                clearInterval(progressPollInterval);
                progressPollInterval = null;
              }
            }
          }
        }
      })
      .catch(() => {
        // Ignore polling errors
      });
  }, 3000);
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

  // DEBUG: Log error details
  console.error('[MoviePlayer] Video error:', {
    code,
    message: error?.message,
    src,
    networkState: el?.networkState,
    readyState: el?.readyState,
  });

  // Retry on network errors (code 3 = MEDIA_ERR_DECODE, code 4 = MEDIA_ERR_SRC_NOT_SUPPORTED)
  // This can happen when torrent hasn't downloaded enough bytes yet
  if ((code === 3 || code === 4) && streamRetryCount < 20) {
    streamRetryCount++;

	console.warn(`[MoviePlayer] Retrying stream in 5.0s (attempt ${streamRetryCount}/20)...`);
    if (streamRetryTimeout) {
      clearTimeout(streamRetryTimeout);
    }
    
    streamRetryTimeout = window.setTimeout(() => {
      console.log(`[MoviePlayer] Retrying stream attempt ${streamRetryCount}...`);
      if (el) {
        el.load(); // Reload the video
      }
      streamRetryTimeout = null;
    }, 5000);
    
    return;
  }

  // For other errors or max retries exceeded, update the UI
  if (streamRetryCount >= 5) {
    console.error('[MoviePlayer] Max retries exceeded');
  }
  streamError.value = t('movie.streamFailed');
  emit('streamError', streamError.value);
};

const startStreamingForSelectedTorrent = async () => {
  stopVideoPlayback();
  streamUrl.value = null;
  hasAppliedResume.value = false; // Reset resume state for new stream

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
    // Reset state when movie changes
    hasAppliedResume.value = false;
    hasInitializedTorrent.value = false;
    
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
    // Clear progress polling
    if (progressPollInterval) {
      clearInterval(progressPollInterval);
      progressPollInterval = null;
    }
    // Proactively detach the media source so that the browser does not
    // keep a streaming request alive during navigation/reload.
    streamUrl.value = null;
    const el = videoEl.value;
    if (el) {
      try {
        el.removeEventListener('seeking', handleSeeking);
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
    if (progressPollInterval) {
      clearInterval(progressPollInterval);
      progressPollInterval = null;
    }
    if (streamRetryTimeout) {
      clearTimeout(streamRetryTimeout);
      streamRetryTimeout = null;
    }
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
