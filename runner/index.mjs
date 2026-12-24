// L'exécuteur : il demande du travail à la boîte noire et lance les agents, une mission à la fois. Démarré par `npm start`.
import { existsSync } from 'node:fs';
import { hostname } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { listAgents } from './agents.mjs';
import { Blackbox } from './blackbox.mjs';
import { readProjects } from './config.mjs';
import { installExample } from './example.mjs';
import { runMission, STOPPED } from './mission.mjs';
import { Workspace } from './workspace.mjs';

const PAUSE_MS = 2_000;
const MISSION_TIMEOUT_MS = 30 * 60_000;

const envFile = new URL('../.env', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);
const { BLACKBOX_URL: url, BLACKBOX_RUNNER_KEY: runnerKey, BLACKBOX_API_KEY: sensorKey } = process.env;
if (!runnerKey) {
  console.error('Exécuteur : clé absente. Lance npm run setup, puis npm run db:seed.');
  process.exit(1);
}
const blackbox = new Blackbox({ url, runnerKey, sensorKey });
const log = (text) => console.log(`[exécuteur] ${text}`);

if (!readProjects().length) log(`projet d’exemple installé : ${(await installExample()).path}`);

let closing = false;
let working;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (closing) process.exit(1);
    closing = true;
    working?.abort(new Error('L’exécuteur s’est arrêté pendant la mission.'));
  });
}

const state = async (current) => ({
  name: hostname(),
  agents: await listAgents(),
  projects: readProjects().map(({ name, check, ideas }) => ({ name, check, ideas })),
  current,
});

const findProject = (name) => {
  const project = readProjects().find((p) => p.name === name);
  if (!project) throw new Error(`Le projet « ${name} » n’est plus déclaré sur ce poste.`);
  return project;
};

/** Pendant la mission, on continue à se manifester, et on guette une demande d'arrêt. */
async function watch(id, abort, finished) {
  while (!finished.aborted) {
    await sleep(PAUSE_MS, undefined, { signal: finished }).catch(() => {});
    if (finished.aborted) return;
    const answer = await blackbox.sync(await state(id)).catch(() => null);
    if (answer?.stop && !finished.aborted) return abort.abort(STOPPED);
  }
}

async function work({ mission, previous }) {
  const abort = new AbortController();
  const finished = new AbortController();
  working = abort;
  const timer = setTimeout(() => abort.abort(new Error('Mission trop longue : arrêtée après 30 minutes.')), MISSION_TIMEOUT_MS);
  void watch(mission.id, abort, finished.signal);
  log(`mission confiée à ${mission.agent} sur ${mission.project}`);
  let result;
  try {
    result = await runMission({ mission, previous, project: findProject(mission.project), blackbox, signal: abort.signal });
  } catch (error) {
    result = { status: 'FAILED', note: error.message, hasCopy: existsSync(Workspace.folder(mission.id)) };
  } finally {
    clearTimeout(timer);
    finished.abort();
    working = undefined;
  }
  await blackbox.report(mission.id, result);
  log(`mission terminée : ${{ REVIEW: 'à relire', STOPPED: 'arrêtée', FAILED: `échec, ${result.note}` }[result.status]}`);
}

async function settle({ kind, mission: { id, project } }) {
  if (kind === 'discard') {
    await Workspace.remove(id);
    return blackbox.report(id, { status: 'DISCARDED', hasCopy: false });
  }
  try {
    const note = await (await Workspace.open(id)).keep(findProject(project));
    await Workspace.remove(id).catch(() => {}); // le travail est déjà dans le projet
    await blackbox.report(id, { status: 'KEPT', note, hasCopy: false });
    log(`travail gardé dans ${project}`);
  } catch (error) {
    await blackbox.report(id, { status: 'REVIEW', note: `Impossible d’ajouter ce travail au projet : ${error.message}` });
  }
}

let reachable;
const announce = (ok, detail = '') => {
  if (ok !== reachable) log(ok ? 'prêt, en attente de missions' : `la boîte noire ne répond pas${detail}, nouvel essai toutes les 2 s`);
  reachable = ok;
};

while (!closing) {
  try {
    const { job } = await blackbox.sync(await state(null));
    announce(true);
    if (job) {
      await (job.kind === 'run' ? work(job) : settle(job));
      continue;
    }
  } catch (error) {
    announce(false, error.status ? ` (${error.message})` : '');
  }
  await sleep(PAUSE_MS);
}
process.exit(0);
