import { defineConfig } from 'vitest/config';

// https://vitest.dev/config/
export default defineConfig({
  test: {
    exclude: ['**/node_modules/**', '**/dist/**', '**/.kilo/**', '**/.git/**'],
  },
});
