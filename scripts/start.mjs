// Démarre l'API et l'exécuteur ensemble. Ctrl+C arrête les deux.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const node = (file) => spawn(process.execPath, [fileURLToPath(new URL(file, import.meta.url))], { stdio: 'inherit' });
const api = node('../apps/api/dist/main.js');
const runner = node('../runner/index.mjs');

// Le terminal envoie Ctrl+C aux deux : on attend seulement qu'ils finissent proprement.
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => [api, runner].forEach((child) => child.kill(signal)));
api.on('exit', (code) => {
  runner.kill();
  process.exitCode = code ?? 0;
});
// Sans exécuteur, la boîte noire enregistre toujours : on ne coupe pas l'API pour lui.
runner.on('exit', (code) => code && console.error('L’exécuteur s’est arrêté : tu ne peux plus confier de mission.'));
