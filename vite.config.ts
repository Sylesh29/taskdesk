import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  root: 'web',
  plugins: [react(), tailwindcss()],
  build: { outDir: '../dist', emptyOutDir: true },
  server: {
    port: 5271,
    proxy: {
      '/api': { target: 'http://127.0.0.1:5270', headers: { host: '127.0.0.1:5270' } },
      '/ws': { target: 'ws://127.0.0.1:5270', ws: true },
      '/pty': { target: 'ws://127.0.0.1:5270', ws: true },
    },
  },
});
