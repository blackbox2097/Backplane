import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'fs';

const VERSION = (readFileSync(new URL('../backend/app/version.py', import.meta.url), 'utf8').match(/__version__\s*=\s*"([^"]+)"/) || [])[1] || 'dev';
const API = process.env.ITVENTAR_API || 'http://localhost:3100';

export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(VERSION), __APP_NAME__: JSON.stringify('ITventar') },
  server: { proxy: { '/api': API, '/ws': { target: API.replace('http', 'ws'), ws: true } } },
  build: { outDir: 'dist', sourcemap: false, rollupOptions: { output: { manualChunks: { vendor: ['react', 'react-dom', 'react-router-dom'], ui: ['lucide-react'] } } } },
});
