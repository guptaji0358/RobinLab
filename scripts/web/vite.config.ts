import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Home page only. Build output: scripts/web/dist/ (see README.md).
// Dev only: /api/* goes to the local projects service (dev_server.py also
// proxies it). Production uses the Cloudflare Pages Function in scripts/functions/.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:8001',
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
