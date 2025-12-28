import { defineConfig, loadEnv, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';
import vuetify from 'vite-plugin-vuetify';
import path from 'path';

function stripDepSourceMapComments(): Plugin {
  const re = /\/\/# sourceMappingURL=.*$/gm;
  return {
    name: 'strip-dep-sourcemap-comments',
    apply: 'serve',
    enforce: 'post',
    transform(code, id) {
      // Only touch optimized dependency chunks served from Vite's .vite/deps
      if (!id.includes('/node_modules/.vite/deps/')) {
        return null;
      }
      const next = code.replace(re, '');
      if (next === code) return null;
      return { code: next, map: null };
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const proxyTarget = env.VITE_PROXY_TARGET || 'http://localhost:3000';

  return {
    plugins: [vue(), vuetify({ autoImport: true }), stripDepSourceMapComments()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, 'src'),
        '@hypertube/shared': path.resolve(__dirname, '../shared'),
      },
    },
    server: {
      port: 5173,
      host: true,
      proxy: {
        '/v1': {
          target: proxyTarget,
          changeOrigin: true,
        },
        '/uploads': {
          target: proxyTarget,
          changeOrigin: true,
        },
      },
    },
  };
});
