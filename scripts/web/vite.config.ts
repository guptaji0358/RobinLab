import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Home page only. Build output: scripts/web/dist/ (see README.md).
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
