import { createApp } from 'vue';
import App from './App.vue';
import { router } from './router';
import { i18n } from './i18n';
import { vuetify } from './plugins/vuetify';

import '@mdi/font/css/materialdesignicons.css';
import './assets/main.css';

if (typeof window !== 'undefined') {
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
          });
        }
      } catch {
      }
      return Promise.resolve();
    };
  }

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
            });
          }
          return result;
        } catch {
          return Promise.resolve();
        }
      };
    }
  }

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
        message.includes('Fullscreen request denied') ||
        message.includes(
          'The fetching process for the media resource was aborted by the user agent at the user\'s request',
        ))
    ) {
      event.preventDefault();
    }
  });
  console.error = () => {};
  console.warn = () => {};
}

const app = createApp(App);
app.config.errorHandler = () => {};
app.use(router);
app.use(i18n);
app.use(vuetify);
app.mount('#app');
