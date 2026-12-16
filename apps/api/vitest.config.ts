import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    dir: 'src',
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
