import { defineConfig } from 'vite';

export default defineConfig({
  // The GitHub Actions workflow sets this automatically for either:
  // - https://USERNAME.github.io/
  // - https://USERNAME.github.io/REPOSITORY/
  base: process.env.VITE_BASE_PATH || '/',
  build: {
    target: 'es2022',
    sourcemap: true,
    rollupOptions: {
      input: {
        main: 'index.html',
        rejoin: 'blog/rejoin-speculative-decoding.html',
      },
    },
  },
});
