import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: resolve('src/renderer'),
  plugins: [react()],
  resolve: { alias: { 'html-to-image': resolve('src/renderer/src/vendor/html-to-image/index.ts') } },
  build: { assetsInlineLimit: (file: string) => (file.endsWith('.woff2') ? false : undefined) },
  server: { host: '127.0.0.1', port: 5180, strictPort: true }
});
