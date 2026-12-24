// Tout l'outil dans un vrai Kubernetes sur ton poste, avec Grafana. Gratuit, sans compte, sans date de fin.
//   npm run k8s:local up      crée le cluster ou le met à jour, puis envoie des sessions fictives
//   npm run k8s:local stop    l'éteint et rend la mémoire, sans perdre les données
//   npm run k8s:local start   le rallume
//   npm run k8s:local demo    renvoie des sessions fictives, pour avoir des courbes
//   npm run k8s:local down    supprime le cluster et ses données
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const URL_API = 'http://127.0.0.1:4200';
const URL_GRAFANA = 'http://127.0.0.1:3300';
const NODE = 'blackbox-control-plane';
const IMAGES = ['blackbox-api:local', 'blackbox-migrate:local', 'blackbox-analyzer:local'];

const run = (program, args, options = {}) => execFileSync(program, args, { stdio: 'inherit', ...options });
const read = (program, args) => execFileSync(program, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
// Le contexte est toujours donné : jamais un autre cluster par erreur.
const cluster = ['--context', 'kind-blackbox'];
const kubectl = (...args) => run('kubectl', [...cluster, ...args]);

/** kind installé sur le poste, ou posé dans .local/bin. */
function kindProgram() {
  const local = `.local/bin/kind${process.platform === 'win32' ? '.exe' : ''}`;
  if (existsSync(local)) return fileURLToPath(new URL(`../${local}`, import.meta.url));
  try {
    read('kind', ['version']);
    return 'kind';
  } catch {
    throw new Error('kind est introuvable : https://kind.sigs.k8s.io/docs/user/quick-start/#installation');
  }
}

const exists = (...args) => {
  try {
    read('kubectl', [...cluster, ...args]);
    return true;
  } catch {
    return false;
  }
};

async function ready() {
  for (const w of ['statefulset/postgres', 'statefulset/kafka', 'deploy/api', 'deploy/analyzer']) {
    kubectl('-n', 'blackbox', 'rollout', 'status', w, '--timeout=600s');
  }
  for (const w of ['collector', 'prometheus', 'tempo', 'grafana']) {
    kubectl('-n', 'observability', 'rollout', 'status', `deploy/${w}`, '--timeout=600s');
  }
  for (let i = 0; i < 60; i++) {
    if (await fetch(`${URL_API}/health`).then((r) => r.ok, () => false)) return;
    await sleep(1000);
  }
  throw new Error(`${URL_API} ne répond pas.`);
}

function show() {
  console.log(`
L'outil  : ${URL_API}
Grafana  : ${URL_GRAFANA}
Compte   : kubectl --context kind-blackbox -n blackbox exec -it deploy/api -- node apps/api/dist/cli/user.js add ton-nom
Éteindre : npm run k8s:local stop`);
}

const commands = {
  async up() {
    const kind = kindProgram();
    run('docker', ['build', '-q', '--target', 'migrate', '-t', 'blackbox-migrate:local', '.']);
    run('docker', ['build', '-q', '--target', 'api', '-t', 'blackbox-api:local', '.']);
    run('docker', ['build', '-q', '-t', 'blackbox-analyzer:local', 'apps/analyzer']);
    if (!read(kind, ['get', 'clusters']).split(/\s+/).includes('blackbox')) {
      run(kind, ['create', 'cluster', '--config', 'deploy/k8s/local/kind.yaml', '--wait', '120s']);
    }
    run('docker', ['start', NODE], { stdio: 'ignore' });
    run(kind, ['load', 'docker-image', '--name', 'blackbox', ...IMAGES]);
    kubectl('apply', '-k', 'deploy/k8s/observability');
    kubectl('apply', '-f', 'deploy/k8s/base/namespace.yaml');
    if (!exists('-n', 'blackbox', 'get', 'secret', 'blackbox')) {
      const secret = read(process.execPath, ['scripts/k8s-secret.mjs']);
      run('kubectl', [...cluster, 'create', '-f', '-'], { input: secret, stdio: ['pipe', 'inherit', 'inherit'] });
    }
    const updated = exists('-n', 'blackbox', 'get', 'deploy', 'api');
    kubectl('apply', '-k', 'deploy/k8s/local');
    // Même étiquette d'image d'une fois sur l'autre : sans cela, Kubernetes garderait l'ancienne version.
    if (updated) kubectl('-n', 'blackbox', 'rollout', 'restart', 'deploy/api', 'deploy/analyzer');
    await ready();
    await commands.demo();
  },
  async demo() {
    const key = read('kubectl', [...cluster, '-n', 'blackbox', 'get', 'secret', 'blackbox', '-o', 'jsonpath={.data.BLACKBOX_API_KEY}']);
    process.env.BLACKBOX_URL = URL_API;
    process.env.BLACKBOX_API_KEY = Buffer.from(key, 'base64').toString();
    const { sendDemo } = await import('../sensors/demo.mjs');
    console.log(`${(await sendDemo()).length} sessions fictives envoyées.`);
    show();
  },
  stop() {
    run('docker', ['stop', NODE]);
  },
  async start() {
    run('docker', ['start', NODE]);
    for (let i = 0; i < 60 && !exists('get', '--raw', '/readyz'); i++) await sleep(1000);
    await ready();
    show();
  },
  down() {
    run(kindProgram(), ['delete', 'cluster', '--name', 'blackbox']);
  },
};

const command = commands[process.argv[2]];
if (!command) {
  console.error(`Commandes : ${Object.keys(commands).join(', ')}`);
  process.exit(1);
}
try {
  await command();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
