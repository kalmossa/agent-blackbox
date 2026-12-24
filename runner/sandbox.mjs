// Les commandes d'un agent tournent dans un conteneur jetable : pas de réseau, et rien d'autre du poste que la copie de travail.
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const TIMEOUT_MS = 120_000;
const PULL_TIMEOUT_MS = 10 * 60_000;
const MAX_OUTPUT = 6_000;
/** Codes de Docker lui-même, pas de la commande. */
const DOCKER_FAILED = 125;

export class SandboxError extends Error {}

/** Garde le début et la fin : l'erreur utile est souvent à la fin. */
export function shorten(text, max = MAX_OUTPUT) {
  if (text.length <= max) return text;
  const half = Math.floor(max / 2);
  return `${text.slice(0, half)}\n… ${text.length - max} caractères coupés …\n${text.slice(-half)}`;
}

export function dockerArgs({ name, root, image, network }, command) {
  const user = process.getuid ? `${process.getuid()}:${process.getgid()}` : '1000:1000';
  return [
    'run', '--rm', '--init', '--pull', 'never', '--name', name,
    '--network', network ? 'bridge' : 'none',
    '--memory', '1g', '--cpus', '2', '--pids-limit', '256',
    '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
    '--user', user, '--env', 'HOME=/tmp', '--env', 'CI=1', '--env', 'NO_COLOR=1',
    '--volume', `${root}:/projet`, '--workdir', '/projet',
    image, 'sh', '-c', command,
  ];
}

const docker = (args, options) => new Promise((resolve, reject) => {
  execFile('docker', args, { windowsHide: true, ...options }, (error, stdout, stderr) => (error ? reject(Object.assign(error, { stderr })) : resolve(stdout)));
});

/** À part, avant la commande : sinon le téléchargement se mélange à sa sortie et mange son temps. */
async function ensureImage(image, signal) {
  if (await docker(['image', 'inspect', '--format', 'ok', image], { signal }).catch(() => '')) return;
  await docker(['pull', '--quiet', image], { signal, timeout: PULL_TIMEOUT_MS }).catch((error) => {
    signal?.throwIfAborted();
    throw new SandboxError(error.code === 'ENOENT' ? 'Docker est introuvable.' : `L’image Docker « ${image} » n’a pas pu être téléchargée : ${error.stderr.trim().slice(0, 300)}`);
  });
}

export class Sandbox {
  constructor({ root, image, signal }) {
    Object.assign(this, { root, image, signal });
  }

  /** @returns {Promise<{ ok: boolean, output: string }>} */
  async run(command, { network = false, timeout = TIMEOUT_MS } = {}) {
    this.signal?.throwIfAborted();
    await (this.pulled ??= ensureImage(this.image, this.signal));
    const name = `boite-noire-${randomUUID().slice(0, 12)}`;
    const args = dockerArgs({ name, root: this.root, image: this.image, network }, command);
    return new Promise((resolve, reject) => {
      this.signal?.throwIfAborted();
      const child = spawn('docker', args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      let output = '';
      let late = false;
      const add = (text) => {
        // Une commande bavarde ne doit pas remplir la mémoire.
        output = output.length > 400_000 ? output.slice(-200_000) + text : output + text;
      };
      child.stdout.setEncoding('utf8').on('data', add);
      child.stderr.setEncoding('utf8').on('data', add);
      // Tuer le client Docker laisserait le conteneur tourner : on supprime le conteneur.
      const kill = () => execFile('docker', ['rm', '--force', name], { windowsHide: true }, () => {});
      const timer = setTimeout(() => {
        late = true;
        kill();
      }, timeout);
      this.signal?.addEventListener('abort', kill, { once: true });
      const done = (settle) => {
        clearTimeout(timer);
        this.signal?.removeEventListener('abort', kill);
        settle();
      };
      child.on('error', () => done(() => reject(new SandboxError('Docker est introuvable.'))));
      child.on('close', (code) => done(() => {
        if (this.signal?.aborted) return reject(this.signal.reason);
        if (code === DOCKER_FAILED) return reject(new SandboxError(`Docker a refusé de lancer la commande : ${output.trim().slice(0, 300)}`));
        const text = shorten(output.trim());
        if (late) return resolve({ ok: false, output: `${text}\nArrêtée après ${timeout / 1000} s.`.trim() });
        resolve({ ok: code === 0, output: code === 0 ? text : `${text}\nCode de sortie : ${code}`.trim() });
      }));
    });
  }
}
