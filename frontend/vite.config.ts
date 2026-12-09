// Blood Bank Provenance System - CSE464 Term Project
// frontend/vite.config.ts
// The dev server sends /api to the local API, so the session cookie stays
// on one origin (no cross-site cookies needed).
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:4400' },
  },
});
