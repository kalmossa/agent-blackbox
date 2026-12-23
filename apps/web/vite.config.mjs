import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig, loadEnv, normalizePath } from 'vite';

const SITE = 'https://kalmossa.github.io/agent-blackbox/';
const PITCH = 'Enregistre ce que font les agents IA, vérifie ce qu’ils racontent, les arrête avant une action dangereuse.';

/** Démo en ligne : l'API est remplacée par une version qui tourne dans le navigateur. */
const demo = () => ({
  name: 'demo',
  enforce: 'pre',
  resolveId: (source, importer) =>
    /^\.(\/lib)?\/api$/.test(source) && importer && !importer.includes('/src/demo/')
      ? normalizePath(fileURLToPath(new URL('src/demo/api.ts', import.meta.url)))
      : null,
  transformIndexHtml: () =>
    [
      { name: 'description', content: PITCH },
      { property: 'og:title', content: 'Boîte noire pour agents IA' },
      { property: 'og:description', content: PITCH },
      { property: 'og:url', content: SITE },
      { property: 'og:image', content: `${SITE}apercu.jpg` },
      { name: 'twitter:card', content: 'summary_large_image' },
    ].map((attrs) => ({ tag: 'meta', attrs, injectTo: 'head' })),
});

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '../..', '');
  return {
    plugins: [svelte(), mode === 'demo' && demo()],
    // Adresses relatives : la démo est servie depuis un sous-dossier.
    ...(mode === 'demo' && { base: './', publicDir: 'demo-public', build: { outDir: 'dist-demo' } }),
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      proxy: {
        '/v1': { target: env.BLACKBOX_URL },
      },
    },
  };
});
