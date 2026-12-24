// Les agents que ce poste sait lancer, et ce qui leur manque pour travailler.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const FRESH_MS = 30_000;

const works = (program, args) => run(program, args, { timeout: 10_000, windowsHide: true }).then(({ stdout }) => stdout, () => null);

async function localProblem({ INVESTIGATOR_MODEL: model, INVESTIGATOR_URL: url }) {
  if (!model || !url) return 'Aucun modèle local : renseigne INVESTIGATOR_MODEL et INVESTIGATOR_URL dans .env.';
  try {
    const { models } = await (await fetch(new URL('/api/tags', url), { signal: AbortSignal.timeout(3_000) })).json();
    return models.some((m) => m.name === model || m.name === `${model}:latest`) ? '' : `Le modèle ${model} n’est pas installé dans Ollama.`;
  } catch {
    return 'Ollama ne répond pas : démarre-le.';
  }
}

async function claudeProblem() {
  const status = await works('claude', ['auth', 'status', '--json']);
  if (status === null) return 'Claude Code est absent, ou pas connecté : lance « claude auth login ».';
  return JSON.parse(status).loggedIn ? '' : 'Claude Code n’est pas connecté : lance « claude auth login ».';
}

let known = { at: 0, agents: [] };

export async function listAgents(env = process.env) {
  if (Date.now() - known.at < FRESH_MS) return known.agents;
  const [docker, local, claude] = await Promise.all([
    works('docker', ['info', '--format', '{{.ServerVersion}}']),
    localProblem(env),
    claudeProblem(),
  ]);
  const noDocker = docker?.trim() ? '' : 'Docker est éteint : démarre Docker Desktop.';
  const agent = (id, name, model, about, problem) => ({ id, name, model, about, ready: !(noDocker || problem), reason: noDocker || problem });
  const agents = [
    agent('agent-local', 'Agent local', env.INVESTIGATOR_MODEL ?? '', 'Tourne entièrement sur ton PC : gratuit, et rien ne sort. Bien pour les petites corrections.', local),
    agent('claude-code', 'Claude Code', '', 'Le Claude Code installé sur ton PC, avec ton abonnement. Plus fort, mais les fichiers lus sont envoyés à Anthropic.', claude),
  ];
  known = { at: Date.now(), agents };
  return agents;
}
