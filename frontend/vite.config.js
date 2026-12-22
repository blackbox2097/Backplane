import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'fs';

// SM_VERSION_V1: verzija se cita iz backend/app/version.py (jedini izvor)
const APP_VERSION = (readFileSync(new URL('../backend/app/version.py', import.meta.url), 'utf8')
  .match(/__version__\s*=\s*"([^"]+)"/) || [])[1] || 'dev';

// APP_NAME_V1: ime aplikacije, takodje iz version.py
const APP_NAME = readFileSync(new URL('../backend/app/version.py', import.meta.url), 'utf8').match(/^APP_NAME\s*=\s*"([^"]+)"/m)[1];

// I18N_V1: katalog tekstova stanja/upozorenja -- isti fajl koristi backend (app/services/i18n.py)
const STATUS_MESSAGES = readFileSync(new URL('../backend/app/status_messages.json', import.meta.url), 'utf8');
// APP_NAME_V1: {app} u katalogu = ime aplikacije; tekst upisan u bazu pod starim imenom se i dalje prevodi (kao _st_load u i18n.py)
const catalog = () => {
  const { exact, ...rest } = JSON.parse(STATUS_MESSAGES);
  const named = (x, name) => JSON.parse(JSON.stringify(x).replaceAll('{app}', name));
  const out = {};
  for (const [k, val] of Object.entries(exact)) for (const n of [APP_NAME, 'Server Manager']) out[k.replaceAll('{app}', n)] = named([val[0] || k, val[1]], APP_NAME);
  return JSON.stringify({ exact: out, ...named(rest, APP_NAME) });
};

export default defineConfig({
  plugins: [react(), { name: 'app-name', transformIndexHtml: html => html.replaceAll('%APP_NAME%', APP_NAME) }],
  define: { __APP_VERSION__: JSON.stringify(APP_VERSION), __APP_NAME__: JSON.stringify(APP_NAME), __STATUS_MESSAGES__: catalog() },
  server: {
    proxy: {
      '/api': 'http://localhost:3000',
      '/ws':  { target: 'ws://localhost:3000', ws: true },
    },
  },
  build: {
    outDir:    'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          vendor:   ['react', 'react-dom', 'react-router-dom'],
          charts:   ['recharts'],
          ui:       ['lucide-react'],
        },
      },
    },
  },
});
