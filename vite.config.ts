import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { nodePolyfills } from 'vite-plugin-node-polyfills';

// PerpPilot scaffold (Phase 1): Vite + React + Tailwind.
// nodePolyfills is required because @drift-labs/sdk expects Node globals
// (Buffer, process) in the browser bundle. Wired in at build milestone.
export default defineConfig({
  plugins: [react(), tailwindcss(), nodePolyfills()],
  define: {
    'process.env': {},
  },
  server: {
    port: 5173,
  },
});
