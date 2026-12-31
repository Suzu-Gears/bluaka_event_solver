/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { pwaAppUpdate } from 'pwa-app-update/vite';
import { appUpdateConfig } from './pwa-app-update.config';

export default defineConfig({
  // version.json・cache-manifest.json・sw.js を書き出し、__BUILD_STAMP__ と __APP_VERSION__ を埋め込む
  plugins: [react(), pwaAppUpdate({ config: appUpdateConfig })],
  server: {
    // npm run dev:api (wrangler pages dev) で動かした同期 API へ転送する
    proxy: {
      '/api': 'http://127.0.0.1:8788',
    },
  },
  optimizeDeps: {
    // 事前のまとめ直しをすると、隣の highs.wasm を見つけられなくなる
    exclude: ['highs'],
  },
  test: {
    environment: 'node',
    exclude: ['**/node_modules/**', '**/dist/**'],
  },
});
