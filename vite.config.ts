import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig(({ isSsrBuild }) => ({
  plugins: [react()],
  base: '/beautify/',
  build: { copyPublicDir: !isSsrBuild },
  worker: { format: 'es' },
  test: { include: ['src/**/*.test.ts'] },
}));
