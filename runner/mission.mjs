// Une mission, du début à la fin : copier le projet, lancer l'agent, contrôler, rendre le résultat.
import { randomUUID } from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';
import { Recorder } from './blackbox.mjs';
import { runClaude } from './claude.mjs';
import { runLocal } from './local.mjs';
import { Sandbox } from './sandbox.mjs';
import { Workspace } from './workspace.mjs';

const PREPARE_TIMEOUT_MS = 10 * 60_000;
export const STOPPED = 'arrêt demandé';

function localModel({ INVESTIGATOR_MODEL: model, INVESTIGATOR_URL: baseURL }) {
  const client = new Anthropic({ baseURL, apiKey: 'local' });
  return (request, signal) => client.messages.create({ model, thinking: { type: 'adaptive' }, ...request }, { signal });
}

async function prepare(project, sandbox) {
  if (!project.prepare) return;
  const { ok, output } = await sandbox.run(project.prepare, { network: true, timeout: PREPARE_TIMEOUT_MS });
  if (!ok) throw new Error(`La préparation du projet a échoué : ${output.slice(-500)}`);
}

/** Le contrôle ne dépend pas de l'agent : même commande, relancée après lui, dans un conteneur neuf. */
async function verify(project, sandbox, signal) {
  const command = project.check;
  if (!command) return undefined;
  const { ok, output } = await sandbox.run(command);
  return { command, ok, output, ...(!ok && { failedBefore: await failedBefore(project, signal) }) };
}

/** Un contrôle rouge n'accuse l'agent que s'il était vert avant lui : on le relance sur une copie neuve. */
async function failedBefore(project, signal) {
  const id = randomUUID();
  try {
    const { root } = await Workspace.create(id, project);
    const sandbox = new Sandbox({ root, image: project.image, signal });
    await prepare(project, sandbox);
    return !(await sandbox.run(project.check)).ok;
  } catch {
    return false; // dans le doute, on montre l'échec sans l'excuser
  } finally {
    await Workspace.remove(id).catch(() => {});
  }
}

export async function runMission({ mission, previous, project, blackbox, signal, env = process.env, call = localModel(env), agents = {} }) {
  const { id, agent, instruction } = mission;
  const parent = previous.at(-1);
  const work = parent?.hasCopy ? await Workspace.takeOver(id, parent.id) : await Workspace.create(id, project);
  const { root, folder } = work;
  const sandbox = new Sandbox({ root, image: project.image, signal });
  const recorder = new Recorder(blackbox, { sessionId: id, agent, cwd: root, signal });
  const context = { id, instruction, previous, check: project.check, folder, root, sandbox, recorder, signal };
  const launch = {
    'agent-local': () => runLocal({ ...context, call, model: env.INVESTIGATOR_MODEL, contextLimit: Number(env.INVESTIGATOR_CONTEXT) }),
    'claude-code': () => runClaude(context),
    ...agents,
  }[agent];
  if (!launch) throw new Error(`Agent inconnu : ${agent}`);

  let answer;
  let problem;
  try {
    if (!parent?.hasCopy) await prepare(project, sandbox);
    answer = await launch();
  } catch (error) {
    problem = signal.aborted ? signal.reason : error;
  }
  // Claude Code ferme sa session lui-même, sauf s'il a été coupé.
  if (agent !== 'claude-code' || problem) await recorder.add('session_end', { reason: problem ? 'interrompue' : 'mission finie' }).catch(() => {});

  // Même interrompu, l'agent a pu changer des fichiers : on les montre.
  const { files, diff } = await work.collect(instruction);
  if (problem) {
    const stopped = problem === STOPPED;
    return { status: stopped ? 'STOPPED' : 'FAILED', files, diff, hasCopy: true, note: stopped ? 'Arrêtée avant la fin.' : String(problem.message ?? problem).slice(0, 1000) };
  }
  const check = await verify(project, sandbox, signal);
  return { status: 'REVIEW', answer, files, diff, hasCopy: true, ...(check && { check }) };
}
