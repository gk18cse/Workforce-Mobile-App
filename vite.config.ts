import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// https://vite.dev/config/
export default defineConfig({
  devtools: {
    apply: 'serve',
  },
  plugins: [react(), tailwindcss()],
  build: {
    rolldownOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replaceAll('\\', '/');
          if (
            normalized.includes('/node_modules/react-dom/') ||
            normalized.includes('/node_modules/react/') ||
            normalized.includes('/node_modules/react-router/') ||
            normalized.includes('/node_modules/react-router-dom/')
          ) {
            return 'vendor-react';
          }
          if (normalized.includes('/node_modules/framer-motion/')) {
            return 'vendor-motion';
          }
          if (
            normalized.includes('/node_modules/@tanstack/react-query/') ||
            normalized.includes('/node_modules/zod/') ||
            normalized.includes('/node_modules/lucide-react/')
          ) {
            return 'vendor-ui';
          }
          return undefined;
        },
      },
    },
  },
});
