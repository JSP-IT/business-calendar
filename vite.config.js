import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  // Relative asset paths, so the built site works from any folder or subpath of a static web server.
  base: './',
  plugins: [vue()],
  build: {
    outDir: 'dist',
    sourcemap: false,
    // Nothing is inlined as data: URLs, so the Content-Security-Policy can stay strict.
    assetsInlineLimit: 0,
    // pdf-lib makes up most of the bundle; it is loaded only when a PDF is exported.
    chunkSizeWarningLimit: 1000,
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./test/setup.js'],
    include: ['test/**/*.test.js'],
  },
});
