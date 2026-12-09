import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: {
    __BUILD_TARGET__: JSON.stringify('test'),
    __BUILD_TIME__: JSON.stringify('test'),
    __APP_VERSION__: JSON.stringify('test'),
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
  },
});
