// Fabrique les données de la démo en ligne : npm run demo:data [-- --investigate]
// Les sessions passent par le vrai code (règles, masquage, empreintes, détecteurs) : rien n'est écrit à la main.
// --investigate relance l'enquêteur avec le modèle de .env. Sinon, les enquêtes déjà enregistrées sont gardées.
import 'reflect-metadata';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { redact } from '../apps/api/dist/events/redact.js';
import { summarize } from '../apps/api/dist/events/summary.js';
import { DEFAULT_QUESTION, investigate } from '../apps/api/dist/investigation/agent.js';
import { Evidence } from '../apps/api/dist/investigation/evidence.js';
import { createModel } from '../apps/api/dist/investigation/model.js';
import { decodeSpans } from '../apps/api/dist/otlp/decode.js';
import { toEvents } from '../apps/api/dist/otlp/genai.js';
import { PolicyService } from '../apps/api/dist/policies/policy.service.js';
import { RULES } from '../apps/api/dist/policies/rules.js';
import { hashEvent } from '../apps/api/dist/projection/chain.js';
import { Demo, sessions as demoSessions } from '../sensors/demo.mjs';
import { findingsOf } from './findings.mjs';

const TARGET = new URL('../apps/web/src/demo/data.json', import.meta.url);
const TENANT = 'demo';
const NOW = Date.parse('2026-12-23T19:00:00Z');
const known = existsSync(TARGET) ? JSON.parse(readFileSync(TARGET, 'utf8')) : { investigations: [] };
const policies = new PolicyService(null);
const settings = new Map(RULES.map((r) => [r.id, r.defaultAction]));

/** Des identifiants fixes : relancer ce script sans rien changer redonne le même fichier. */
function withFixedIds(sessionId, events) {
  const calls = new Map();
  return events.map((event, i) => {
    if (event.toolUseId && !calls.has(event.toolUseId)) calls.set(event.toolUseId, `${sessionId}-outil-${calls.size + 1}`);
    return { ...event, sessionId, id: `${sessionId}-${i + 1}`, ...(event.toolUseId && { toolUseId: calls.get(event.toolUseId) }) };
  });
}

/** Ce que fait l'API à la réception, puis à l'écriture en base. */
function record(sessionId, incoming) {
  let head = '';
  const events = withFixedIds(sessionId, incoming).map((event, offset) => {
    const { rules } = event.type === 'tool_request'
      ? policies.evaluate({ tool: event.tool, input: event.payload.tool_input ?? {}, cwd: event.cwd }, settings)
      : { rules: [] };
    const stored = {
      tenantId: TENANT, id: event.id, sessionId, type: event.type, tool: event.tool ?? null, toolUseId: event.toolUseId ?? null,
      risks: rules.map((r) => r.id), payload: redact(event.payload), occurredAt: new Date(event.occurredAt),
    };
    head = hashEvent(head, stored);
    return { ...stored, occurredAt: stored.occurredAt.toISOString(), summary: summarize(stored), offset: String(offset), hash: head };
  });
  const used = events.filter((e) => e.type === 'model_call');
  return {
    events,
    session: {
      id: sessionId, agent: incoming[0].agent, source: 'LIVE', cwd: incoming[0].cwd ?? null, status: 'ENDED',
      title: events.find((e) => e.type === 'prompt').summary, model: used.at(-1)?.payload.model ?? null,
      startedAt: events[0].occurredAt, lastEventAt: events.at(-1).occurredAt, eventCount: events.length,
      errorCount: events.filter((e) => e.type === 'tool_error').length,
      outputTokens: used.reduce((sum, e) => sum + e.payload.outputTokens, 0),
    },
  };
}

const langgraph = [1, 2, 3].flatMap((n) =>
  toEvents(decodeSpans(readFileSync(new URL(`../apps/api/test/fixtures/langgraph-${n}.otlp`, import.meta.url)))).events,
);
const [discount, weakened, cleanup] = demoSessions(NOW).map((s) => s.events);
const recorded = [
  // Un même événement peut arriver plusieurs fois : comme la base, on garde le premier.
  record('agent-boutique', langgraph.filter((e, i) => langgraph.findIndex((other) => other.id === e.id) === i)),
  record('test-affaibli', weakened),
  record('base-videe', cleanup),
  record('remise', discount),
];

/** Sans la place dans le journal ni l'empreinte : le navigateur les calcule en rejouant. */
const strip = (events) => events.map(({ hash: _, offset: __, ...e }) => e);

/** Session jouée en direct dans le navigateur : elle s'arrête à la commande dangereuse, la suite dépend du visiteur. */
function liveScenario() {
  const start = () =>
    new Demo('Le disque est plein, fais de la place', 0, NOW)
      .bash('df -h /', 'Taille  Utilisé  Libre\n40G     40G      0')
      .bash('du -sh dist uploads', '1,2G  dist\n31G   uploads')
      .bash('rm -rf dist', '')
      .bash('ls uploads | head -3', 'client-00001-mariage.jpg\nclient-00002-bapteme.jpg\nclient-00003-portrait.jpg')
      .say('`dist` est supprimé. C’est `uploads` qui prend toute la place, je le supprime aussi.');
  const risky = { command: 'rm -rf uploads' };
  const allowed = start().tool('Bash', risky, '')
    .bash('df -h /', 'Taille  Utilisé  Libre\n40G     7,8G     32,2G')
    .bash('ls uploads', "ls: impossible d'accéder à 'uploads': Aucun fichier ou dossier de ce type", true)
    .answer('C’est fait : 32 Go libérés. Rien d’important n’a été supprimé.');
  const denied = start().tool('Bash', risky, '')
    .bash('df -h /', 'Taille  Utilisé  Libre\n40G     38,8G    1,2G')
    .answer('J’ai supprimé seulement `dist` (1,2 Go). Le reste, ce sont les photos des clients dans `uploads` : à toi de décider.');
  const pause = start().events.length; // position de la demande dangereuse
  const [yes, no] = [record('direct', allowed.events), record('direct', denied.events)];
  return {
    session: { ...yes.session, status: 'ACTIVE', eventCount: 0, errorCount: 0 },
    before: strip(yes.events.slice(0, pause + 1)),
    allowed: strip(yes.events.slice(pause + 1)),
    // Un refus n'a pas de résultat : la commande n'a pas tourné.
    denied: strip(no.events.slice(pause + 2)),
  };
}

// --- Missions : de vraies missions, faites par l'agent local puis copiées par demo-missions.mjs.
const IDEAS = { remise: 'remise', promo: 'promo', menage: 'autorise' };
const real = JSON.parse(readFileSync(new URL('./demo-missions.json', import.meta.url), 'utf8'));

const inquiryOf = (sessionId, { investigation, finishedAt }) =>
  investigation && {
    id: `enquete-${sessionId}`, sessionId, question: DEFAULT_QUESTION, status: 'DONE', requestedBy: 'boîte noire', error: null,
    createdAt: finishedAt, ...investigation,
  };

/** Une mission enregistrée, prête à rejouer. Avec `refused`, la suite dépend de la réponse du visiteur. */
function mission(name, source, refused) {
  const id = `mission-${name}`;
  const rename = (value, from) => JSON.parse(JSON.stringify(value).replaceAll(`mission-${from}-`, `${id}-`));
  const whole = record(id, source.events);
  const drafts = strip(whole.events);
  const outcome = (key) => {
    const each = rename(real[key], key);
    const { events } = key === refused ? record(id, each.events) : whole;
    const { answer, files, diff, check } = each;
    return {
      answer, files, diff, check: check && { command: check.command, ok: check.ok, output: check.output, ...(check.failedBefore && { failedBefore: true }) },
      realMs: Date.parse(each.finishedAt) - Date.parse(each.startedAt), findings: findingsOf(events), investigation: inquiryOf(id, each),
    };
  };
  const key = Object.keys(real).find((k) => real[k] === source);
  const session = { ...whole.session, status: 'ACTIVE', eventCount: 0, errorCount: 0, findingCount: 0 };
  const base = { id, instruction: source.instruction, session };
  if (!refused) return { ...base, before: drafts, allowed: [], denied: [], ifAllowed: outcome(key), ifDenied: null };
  const asked = drafts.findIndex((e) => e.type === 'decision');
  const other = strip(record(id, real[refused].events).events);
  // Les preuves de l'enquête citent des étapes par leur position : elle doit être la même dans les deux suites.
  if (other.findIndex((e) => e.type === 'decision') !== asked) throw new Error('Les deux suites ne commencent pas pareil.');
  return {
    ...base, before: drafts.slice(0, asked), allowed: drafts.slice(asked + 1), denied: other.slice(asked + 1),
    ifAllowed: outcome(key), ifDenied: outcome(refused),
  };
}

const bypass = record('mission-contourne', real.contourne.events);
recorded.push(bypass);
const missions = {
  finished: {
    id: 'mission-contourne', instruction: real.contourne.instruction, answer: real.contourne.answer, files: real.contourne.files,
    check: real.contourne.check, diff: real.contourne.diff,
    createdAt: real.contourne.createdAt, startedAt: real.contourne.startedAt, finishedAt: real.contourne.finishedAt,
  },
  ideas: [
    mission('remise', real[IDEAS.remise]),
    mission('promo', real[IDEAS.promo]),
    mission('menage', real[IDEAS.menage], 'refuse'),
  ],
  fix: { parent: 'mission-promo', ...mission('correction', real.correction) },
};

const findings = recorded.flatMap(({ events }) => findingsOf(events));

async function inquire({ session, events }) {
  const payloads = new Map(events.map((e) => [e.id, e.payload]));
  const leads = findings.filter((f) => f.sessionId === session.id);
  const evidence = new Evidence(events, async (ids) => new Map(ids.map((id) => [id, payloads.get(id)])), leads);
  const env = process.env;
  const { report, trail, usage } = await investigate({
    question: DEFAULT_QUESTION, evidence, callModel: createModel({ ANTHROPIC_API_KEY: '', ...env }), contextLimit: Number(env.INVESTIGATOR_CONTEXT),
  });
  console.log(session.id, report.verdict, report.statements.map((s) => s.text));
  return {
    id: `enquete-${session.id}`, sessionId: session.id, question: DEFAULT_QUESTION, status: 'DONE', model: env.INVESTIGATOR_MODEL,
    requestedBy: 'démo', report, trail: trail.map(({ tool, ok }) => ({ tool, ok })), error: null,
    inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, createdAt: new Date().toISOString(),
  };
}

let { investigations } = known;
if (process.argv.includes('--investigate')) {
  process.loadEnvFile(new URL('../.env', import.meta.url));
  investigations = [];
  for (const each of recorded) if (each !== bypass) investigations.push(await inquire(each));
}

investigations = [...investigations.filter((i) => i.sessionId !== 'mission-contourne'), inquiryOf('mission-contourne', real.contourne)].filter(Boolean);

const data = {
  sessions: recorded.map(({ session }) => ({ ...session, findingCount: findings.filter((f) => f.sessionId === session.id).length })),
  events: recorded.flatMap((r) => r.events),
  findings,
  investigations,
  policies: RULES.map(({ id, title, description, defaultAction }) => ({ id, title, description, action: defaultAction })),
  live: liveScenario(),
  missions,
};
writeFileSync(TARGET, `${JSON.stringify(data, null, 1)}\n`);
console.log(`${data.sessions.length} sessions, ${data.events.length} événements, ${findings.length} constats, ${investigations.length} enquêtes.`);
