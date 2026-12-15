import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './', // relative paths: works from any folder (CrazyGames iframe, static hosting)
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
  test: { include: ['tests/**/*.test.ts'] },
});
