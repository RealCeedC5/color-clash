import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

const target = process.env.VITE_DEV_SERVER_PROXY ?? 'http://localhost:3001';

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@shared': path.resolve(__dirname, '../shared/src') } },
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': target,
      '/socket.io': { target, ws: true },
    },
    fs: { allow: ['..'] },
  },
});
