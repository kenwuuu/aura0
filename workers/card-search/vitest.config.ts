import { defineConfig } from 'vitest/config';

// The Worker's own suite; the app's vitest config only covers src/**.
export default defineConfig({
  test: {
    root: __dirname,
    environment: 'node',
    include: ['test/**/*.test.ts'],
  },
});
