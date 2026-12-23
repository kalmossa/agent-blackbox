import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '../..', '');
  return {
    plugins: [svelte()],
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      proxy: {
        // Le proxy ajoute la clé : elle n'arrive jamais dans le navigateur.
        '/v1': {
          target: env.BLACKBOX_URL,
          headers: { 'x-api-key': env.BLACKBOX_OPERATOR_KEY ?? '' },
        },
      },
    },
  };
});
