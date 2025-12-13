import { createApp } from 'vue';
import App from './App.vue';
import { router } from './router';
import { i18n } from './i18n';
import { vuetify } from './plugins/vuetify';

import '@mdi/font/css/materialdesignicons.css';
import './assets/main.css';

if (typeof window !== 'undefined') {
  window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
    const reason = event.reason as any;
    const msg =
      typeof reason === 'string'
        ? reason
        : typeof reason?.message === 'string'
        ? reason.message
        : '';
    const name =
      typeof reason?.name === 'string'
        ? reason.name
        : '';

    if (
      msg.includes('The fetching process for the media resource was aborted') ||
      name === 'AbortError'
    ) {
      event.preventDefault();
    }
  });
}

const app = createApp(App);
app.use(router);
app.use(i18n);
app.use(vuetify);
app.mount('#app');
