import { defineConfig } from 'vitest/config';

// https://vitest.dev/config/
export default defineConfig({
  test: {
    // Skip dependency, build, tool cache, and git metadata directories during test discovery.
    exclude: ['**/node_modules/**', '**/dist/**', '**/.kilo/**', '**/.git/**'],
  },
});
