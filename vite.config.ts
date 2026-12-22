import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base so the same dist/ works on GitHub Pages, Cloudflare Pages, and itch.io.
  base: './',
  publicDir: 'public',
  server: {
    port: 5173,
    strictPort: false,
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
    minify: 'esbuild',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        // Keep Three.js in its own long-cached vendor chunk.
        manualChunks: {
          three: ['three'],
        },
        entryFileNames: 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
});
