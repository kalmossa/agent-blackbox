// Construit l'API sans rien afficher, sauf si ça échoue : la commande d'après a mieux à dire.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const { status, stdout, stderr } = spawnSync('npm run -s build -w api', {
  cwd: fileURLToPath(new URL('..', import.meta.url)), shell: true, encoding: 'utf8',
});
if (status !== 0) {
  console.error(`${stdout}${stderr}`);
  process.exit(status ?? 1);
}
