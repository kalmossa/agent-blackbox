// Les agents que ce poste sait lancer, et ce qui leur manque pour travailler.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const FRESH_MS = 30_000;
/** Un agent vient de tomber ou de revenir : on n'attend pas 30 s pour le dire. */
const RECHECK_MS = 3_000;

const PATIENCE_MS = 10_000;

const works = (program, args) => run(program, args, { timeout: PATIENCE_MS, windowsHide: true }).then(({ stdout }) => stdout, () => null);

async function localProblem({ INVESTIGATOR_MODEL: model, INVESTIGATOR_URL: url }) {
  if (!model || !url) return 'Aucun modèle local : renseigne INVESTIGATOR_MODEL et INVESTIGATOR_URL dans .env.';
  try {
    const { models } = await (await fetch(new URL('/api/tags', url), { signal: AbortSignal.timeout(PATIENCE_MS) })).json();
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

/** Un poste chargé répond parfois trop tard : il faut deux échecs de suite pour déclarer un agent indisponible. */
export function steady(before, now) {
  return now.map((agent) => {
    const last = before.find((a) => a.id === agent.id);
    const failures = agent.ready ? 0 : (last?.failures ?? 1) + 1;
    return failures === 1 ? { ...last, failures } : { ...agent, failures };
  });
}

let known = { at: 0, agents: [] };
const visible = () => known.agents.map(({ failures: _, ...agent }) => agent);

export async function listAgents(env = process.env) {
  const settled = known.agents.every((a) => a.ready && !a.failures);
  if (Date.now() - known.at < (settled ? FRESH_MS : RECHECK_MS)) return visible();
  const [docker, local, claude] = await Promise.all([
    works('docker', ['version', '--format', '{{.Server.Version}}']),
    localProblem(env),
    claudeProblem(),
  ]);
  const noDocker = docker?.trim() ? '' : 'Docker est éteint : démarre Docker Desktop.';
  const agent = (id, name, model, about, problem) => ({ id, name, model, about, ready: !(noDocker || problem), reason: noDocker || problem });
  const agents = [
    agent('agent-local', 'Agent local', env.INVESTIGATOR_MODEL ?? '', 'Tourne entièrement sur ton PC : gratuit, et rien ne sort. Bien pour les petites corrections.', local),
    agent('claude-code', 'Claude Code', '', 'Le Claude Code installé sur ton PC, avec ton abonnement. Plus fort, mais les fichiers lus sont envoyés à Anthropic.', claude),
  ];
  known = { at: Date.now(), agents: steady(known.agents, agents) };
  return visible();
}
