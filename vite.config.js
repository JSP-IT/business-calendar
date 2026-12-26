import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

/**
 * Leaves the Content-Security-Policy of index.html out while developing: Vite's development server adds inline scripts
 * and styles that the policy refuses. The build keeps it.
 */
function noPolicyInDevelopment() {
  return {
    name: 'no-policy-in-development',
    apply: 'serve',
    transformIndexHtml: { order: 'pre', handler: (html) => html.replace(/<meta\s+http-equiv="Content-Security-Policy"[^>]*>/, '') },
  };
}

export default defineConfig({
  // Relative asset paths, so the built site works from any folder or subpath of a static web server.
  base: './',
  plugins: [vue(), noPolicyInDevelopment()],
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
