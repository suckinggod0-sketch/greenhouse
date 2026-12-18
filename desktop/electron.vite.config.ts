import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

export default defineConfig({
  main: {
    build: {
      ...(process.env.FOCUS_BUTLER_BUILD_ROOT ? { outDir: resolve(process.env.FOCUS_BUTLER_BUILD_ROOT, 'main') } : {}),
      rollupOptions: {
        input: resolve('src/main/index.ts'),
        external: ['electron']
      }
    }
  },
  preload: {
    build: {
      ...(process.env.FOCUS_BUTLER_BUILD_ROOT ? { outDir: resolve(process.env.FOCUS_BUTLER_BUILD_ROOT, 'preload') } : {}),
      rollupOptions: {
        input: resolve('src/preload/index.ts'),
        external: ['electron'],
        output: {
          format: 'cjs',
          entryFileNames: '[name].cjs',
          chunkFileNames: '[name]-[hash].cjs'
        }
      }
    }
  },
  renderer: {
    plugins: [react()],
    build: {
      ...(process.env.FOCUS_BUTLER_BUILD_ROOT ? { outDir: resolve(process.env.FOCUS_BUTLER_BUILD_ROOT, 'renderer') } : {}),
      // 字体一律作为独立文件打包：CSP 只允许 font-src 'self'，内联成 data: 会被拦下
      assetsInlineLimit: (file: string) => (file.endsWith('.woff2') ? false : undefined),
      rollupOptions: {
        input: {
          main: resolve('src/renderer/index.html')
        }
      }
    }
  }
});
