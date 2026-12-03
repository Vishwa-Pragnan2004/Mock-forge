import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { createAIMiddleware } from './server/aiProxy.mjs';

function mockForgeApiPlugin(): Plugin {
  return {
    name: 'mockforge-ai-api',
    configureServer(server) {
      server.middlewares.use(createAIMiddleware(server.config.root));
    },
    configurePreviewServer(server) {
      server.middlewares.use(createAIMiddleware(server.config.root));
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), mockForgeApiPlugin()],
});
