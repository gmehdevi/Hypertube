import { createApp } from 'vue';
import App from './App.vue';
import { router } from './router';
import { i18n } from './i18n';
import { vuetify } from './plugins/vuetify';

import '@mdi/font/css/materialdesignicons.css';
import './assets/main.css';

// Best-effort suppression of noisy browser‑level media warnings
// (e.g. autoplay/fullscreen promise rejections coming from internal
// video controls) so they don't surface as console errors while
// keeping real playback failures surfaced via our streamError UI.
if (typeof window !== 'undefined') {
  // Patch HTMLMediaElement.play so its Promise never produces an
  // unhandled rejection in cases where the UA denies autoplay.
  if (typeof (window as any).HTMLMediaElement !== 'undefined') {
    const MediaElementProto = (window as any).HTMLMediaElement
      .prototype as HTMLMediaElement;
    const originalPlay = MediaElementProto.play;

    MediaElementProto.play = function playPatched(
      this: HTMLMediaElement,
      ...args: any[]
    ) {
      try {
        const result = originalPlay.apply(this, args as any);
        if (result && typeof (result as any).catch === 'function') {
          (result as any).catch(() => {
            // Swallow rejections from the underlying play() Promise;
            // playback issues are handled via 'error' events instead.
          });
        }
      } catch {
        // Synchronous play() errors are rare; they will still be
        // reflected on the media element's error state.
      }
      // Always return a resolved Promise so callers of play() never
      // see a rejected Promise.
      return Promise.resolve();
    };
  }

  // Patch Element.requestFullscreen so fullscreen denials do not
  // appear as uncaught Promise rejections.
  if (typeof (Element as any) !== 'undefined') {
    const ElementProto = (Element as any).prototype as any;
    const originalRequestFullscreen = ElementProto.requestFullscreen;
    if (typeof originalRequestFullscreen === 'function') {
      ElementProto.requestFullscreen = function requestFullscreenPatched(
        this: Element,
        ...args: any[]
      ) {
        try {
          const result = originalRequestFullscreen.apply(this, args as any);
          if (result && typeof (result as any).catch === 'function') {
            (result as any).catch(() => {
              // Ignore fullscreen denials; the user can always try
              // again or leave fullscreen.
            });
          }
          return result;
        } catch {
          // In very old browsers requestFullscreen may throw; ignore.
          return Promise.resolve();
        }
      };
    }
  }

  // As a final safety net, swallow specific unhandled Promise
  // rejections commonly produced by browser media policies.
  window.addEventListener('unhandledrejection', (event) => {
    const reason: any = event.reason;
    const message =
      typeof reason === 'string'
        ? reason
        : reason && typeof reason.message === 'string'
        ? reason.message
        : '';

    if (
      message &&
      (message.includes('The play method is not allowed') ||
        message.includes('Fullscreen request denied'))
    ) {
      event.preventDefault();
    }
  });

  // Filter out known noisy autoplay/fullscreen warnings coming from
  // browser‑internal video controls while keeping all other console
  // output intact.
  const originalError = console.error.bind(console);
  const originalWarn = console.warn.bind(console);

  const shouldSilenceMessage = (args: unknown[]) => {
    const first = args[0];
    if (typeof first !== 'string') return false;
    return (
      first.includes('Autoplay is only allowed when approved by the user') ||
      first.includes('Request for fullscreen was denied')
    );
  };

  console.error = (...args: unknown[]) => {
    if (shouldSilenceMessage(args)) {
      return;
    }
    originalError(...args);
  };

  console.warn = (...args: unknown[]) => {
    if (shouldSilenceMessage(args)) {
      return;
    }
    originalWarn(...args);
  };
}

const app = createApp(App);
app.use(router);
app.use(i18n);
app.use(vuetify);
app.mount('#app');
