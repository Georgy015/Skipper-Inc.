import { execSync } from 'node:child_process';
import { defineConfig } from 'vitest/config';

const commit = (() => {
  try { return execSync('git rev-parse --short HEAD').toString().trim(); } catch { return 'dev'; }
})();

export default defineConfig({
  base: './',
  define: { __BUILD__: JSON.stringify(`${commit} · ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`) }, // relative paths: works from any folder (CrazyGames iframe, static hosting)
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
  test: { include: ['tests/**/*.test.ts'] },
});
