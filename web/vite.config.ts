import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 2000 },
  // `pnpm web` plus a running host (`pnpm host:only`): multiplayer through the dev server.
  server: { proxy: { '/ws': { target: 'ws://localhost:5174', ws: true } } },
});
