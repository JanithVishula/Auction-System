import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

const root = fileURLToPath(new URL('../..', import.meta.url));

export default defineConfig(({ mode }) => {
  // Used only by this file. API_PORT is not exposed to the browser.
  const env = loadEnv(mode, root, 'API_');

  return {
    plugins: [react(), tailwindcss()],
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      // The browser sees one address, so cookies work without extra settings.
      proxy: { '/api': `http://127.0.0.1:${env.API_PORT ?? '3000'}` },
    },
  };
});
