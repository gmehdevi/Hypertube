import { createApp } from 'vue';
import App from './App.vue';
import { router } from './router';
import { i18n } from './i18n';
import { vuetify } from './plugins/vuetify';

import '@mdi/font/css/materialdesignicons.css';
import './assets/main.css';

// Ensure media playback promises never produce unhandled rejections
// (e.g. "The fetching process for the media resource was aborted…")
// by always catching the Promise returned by HTMLMediaElement.play.
// Real playback issues are surfaced via 'error' events and the
// streamError UI instead of relying on the play() Promise.
if (typeof window !== 'undefined' && typeof (window as any).HTMLMediaElement !== 'undefined') {
  const MediaElementProto = (window as any).HTMLMediaElement.prototype as HTMLMediaElement;
  const originalPlay = MediaElementProto.play;

  MediaElementProto.play = function playPatched(this: HTMLMediaElement, ...args: any[]) {
    try {
      const result = originalPlay.apply(this, args as any);
      if (result && typeof (result as any).catch === 'function') {
        (result as any).catch(() => {
          // Swallow rejections from the underlying play() Promise;
          // we'll rely on media 'error' events instead.
        });
      }
    } catch {
      // Synchronous play() errors are extremely rare; they will still
      // surface via the media element's 'error' event.
    }
    // Always return a resolved Promise so callers of play() never see
    // a rejected Promise.
    return Promise.resolve();
  };
}

const app = createApp(App);
app.use(router);
app.use(i18n);
app.use(vuetify);
app.mount('#app');
