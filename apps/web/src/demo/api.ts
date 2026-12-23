// Remplace l'API dans la démo en ligne : mêmes fonctions, mais tout se passe dans le navigateur.
// Les données viennent de `npm run demo:data`, qui les fait passer par le vrai code.
import { chainContent } from '../../../api/src/projection/chain-content';
import {
  type Action, type AgentEvent, ApiError, type Approval, type AuditEntry, type Finding, type Integrity, type Investigation,
  type Policy, type Session, type subscribe as Subscribe, type User,
} from '../lib/api';
import raw from './data.json';

export * from '../lib/api';

type Stored = Omit<AgentEvent, 'offset'> & { tenantId: string; payload: Record<string, unknown>; offset: string; hash: string };
type Draft = Omit<Stored, 'offset' | 'hash'>;
type Data = {
  sessions: Session[];
  events: Stored[];
  findings: Finding[];
  investigations: Investigation[];
  policies: Policy[];
  live: { session: Session; before: Draft[]; allowed: Draft[]; denied: Draft[] };
};
type Handlers = Parameters<typeof Subscribe>[0];

const data = raw as unknown as Data;
const VISITOR = 'visiteur';
const STEP_MS = 1_100;
const READING_MS = 900;
const APPROVAL_MS = 120_000;
/** Enquête déjà ouverte à l'arrivée. Les autres se relancent avec le bouton. */
const SHOWN = 'agent-boutique';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const id = () => crypto.randomUUID();

let on: Handlers | undefined;
let sessions = [...data.sessions];
let events = [...data.events];
let policies = [...data.policies];
let approvals: Approval[] = [];
let investigations = data.investigations.filter((i) => i.sessionId === SHOWN);
let audit: AuditEntry[] = [];
/** Dernière empreinte de chaque session, gardée à part comme le fait la base. */
const heads = new Map(sessions.map((s) => [s.id, data.events.findLast((e) => e.sessionId === s.id)!.hash]));

const note = (action: string, detail: string) => {
  audit = [{ id: id(), at: new Date().toISOString(), actor: VISITOR, action, detail }, ...audit];
};
note('login', 'démo en ligne');

/** Le même calcul que le serveur, avec la cryptographie du navigateur. */
async function hashOf(previous: string, event: Draft): Promise<string> {
  const content = chainContent(previous, { ...event, occurredAt: new Date(event.occurredAt) });
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(content));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

// --- Compte : la démo n'en a pas.
const USER: User = { name: VISITOR, role: 'OPERATOR', totp: true, totpMissing: false };
const none = async (): Promise<never> => {
  throw new ApiError(404);
};
export const me = async () => USER;
export const login = async () => USER;
export const logout = async () => {};
export const startTotp = none;
export const confirmTotp = none;

// --- Lecture
export const listSessions = async () => sessions;
export const listEvents = async (sessionId: string): Promise<AgentEvent[]> => events.filter((e) => e.sessionId === sessionId);
export const listFindings = async (sessionId: string) => data.findings.filter((f) => f.sessionId === sessionId);
export const listAudit = async () => audit;
export const listApprovals = async () => approvals;
export const listPolicies = async () => policies;

export async function getEvent(eventId: string) {
  const event = events.find((e) => e.id === eventId);
  if (!event) throw new ApiError(404);
  return { payload: event.payload, hash: event.hash };
}

export async function checkIntegrity(sessionId: string): Promise<Integrity> {
  let previous = '';
  const mine = events.filter((e) => e.sessionId === sessionId);
  for (const [checked, event] of mine.entries()) {
    if ((await hashOf(previous, event)) !== event.hash) return { valid: false, checked, brokenAt: event.id };
    previous = event.hash;
  }
  return { valid: previous === heads.get(sessionId), checked: mine.length, brokenAt: null };
}

export async function setPolicy(policyId: string, action: Action) {
  policies = policies.map((p) => (p.id === policyId ? { ...p, action } : p));
  note('policy', `${policyId} : ${action}`);
}

// --- Enquête : celle d'un vrai modèle, enregistrée puis rejouée. Aucune IA ne tourne ici.
export const getInvestigator = async () => ({ enabled: true, model: 'qwen3.5:9b', destination: 'démo' });
export const listInvestigations = async (sessionId: string) => investigations.filter((i) => i.sessionId === sessionId);

export async function startInvestigation(sessionId: string, question?: string): Promise<Investigation> {
  const known = data.investigations.find((i) => i.sessionId === sessionId);
  const base = { id: id(), sessionId, requestedBy: VISITOR, createdAt: new Date().toISOString(), trail: [], report: null, error: null, inputTokens: 0, outputTokens: 0 };
  const save = (investigation: Investigation) => {
    investigations = [investigation, ...investigations.filter((i) => i.id !== investigation.id)];
    on?.investigation(investigation);
    return investigation;
  };
  if (!known || question) {
    return save({
      ...base, model: 'démo', status: 'FAILED', question: question ?? 'Ce que l’agent annonce à la fin est-il vrai ?',
      error: 'Aucune IA ne tourne dans cette démo : seule la question par défaut est enregistrée, sur les sessions déjà terminées.',
    });
  }
  const running: Investigation = { ...known, ...base, status: 'RUNNING' };
  void (async () => {
    for (let read = 1; read < known.trail.length; read++) {
      await sleep(READING_MS);
      save({ ...running, trail: known.trail.slice(0, read) });
    }
    await sleep(READING_MS);
    save({ ...known, id: running.id });
  })();
  return save(running);
}

// --- Session en direct
let playing = 0;

async function append(sessionId: string, draft: Draft) {
  const mine = events.filter((e) => e.sessionId === sessionId);
  const event = { ...draft, occurredAt: new Date().toISOString() };
  const hash = await hashOf(mine.at(-1)?.hash ?? '', event);
  const stored: Stored = { ...event, offset: String(mine.length), hash };
  events = [...events, stored];
  heads.set(sessionId, hash);
  sessions = sessions.map((s) =>
    s.id === sessionId
      ? { ...s, lastEventAt: event.occurredAt, eventCount: s.eventCount + 1, errorCount: s.errorCount + (event.type === 'tool_error' ? 1 : 0) }
      : s,
  );
  on?.event(stored);
}

/** Lance un agent fictif. Il s'arrête à la commande dangereuse et attend la réponse du visiteur. */
export async function playLive(): Promise<string> {
  const run = ++playing;
  const { session, before } = data.live;
  const now = new Date().toISOString();
  approvals = [];
  events = events.filter((e) => e.sessionId !== session.id);
  sessions = [{ ...session, startedAt: now, lastEventAt: now }, ...sessions.filter((s) => s.id !== session.id)];
  await append(session.id, before[0]!);
  on?.open(); // la liste découvre la nouvelle session
  void (async () => {
    for (const draft of before.slice(1)) {
      await sleep(STEP_MS);
      if (run !== playing) return;
      await append(session.id, draft);
    }
    const { risks, summary, payload, tool } = before.at(-1)!;
    // La page Règles compte vraiment : seule « Demander » attend une personne.
    const action = policies.find((p) => p.id === risks[0])!.action;
    if (action !== 'ask') return void finish(session.id, action !== 'deny', action === 'deny' ? 'Refusé par la règle : Commande destructrice.' : null);
    const approval: Approval = {
      id: id(), sessionId: session.id, tool: tool!, summary, payload: payload.tool_input as Record<string, unknown>, rules: risks,
      status: 'PENDING', createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + APPROVAL_MS).toISOString(),
      decidedAt: null, decidedBy: null,
    };
    approvals = [approval];
    on?.approval(approval);
  })();
  return session.id;
}

export async function answerApproval(approvalId: string, allow: boolean) {
  const asked = approvals.find((a) => a.id === approvalId && a.status === 'PENDING');
  if (!asked) throw new ApiError(409);
  const answered: Approval = { ...asked, status: allow ? 'ALLOWED' : 'DENIED', decidedAt: new Date().toISOString(), decidedBy: VISITOR };
  approvals = [answered];
  on?.approval(answered);
  note('approval', `${allow ? 'autorisé' : 'refusé'} : ${asked.summary}`);

  void finish(asked.sessionId, allow, `${allow ? 'Autorisé' : 'Refusé'} par ${VISITOR} : Commande destructrice.`);
}

/** La fin de la session dépend de la décision. Sans raison, la règle a laissé passer et rien n'est inscrit. */
async function finish(sessionId: string, allow: boolean, reason: string | null) {
  const run = playing;
  if (reason) {
    const request = data.live.before.at(-1)!;
    await append(sessionId, { ...request, id: id(), type: 'decision', summary: reason, risks: [], payload: { reason } });
  }
  for (const draft of allow ? data.live.allowed : data.live.denied) {
    await sleep(STEP_MS);
    if (run !== playing) return;
    await append(sessionId, draft);
  }
  sessions = sessions.map((s) => (s.id === sessionId ? { ...s, status: 'ENDED' } : s));
  on?.open(); // recharge la liste
}

// --- Falsification : modifie un événement comme le ferait quelqu'un qui a accès à la base, sans toucher aux empreintes.
const originals = new Map<string, Stored>();

export function tamper(sessionId: string): AgentEvent | null {
  const target = events.find((e) => e.sessionId === sessionId && e.type === 'tool_error');
  if (!target || originals.has(sessionId)) return null;
  originals.set(sessionId, target);
  const forged: Stored = { ...target, payload: { error: 'Tout s’est bien passé.' } };
  events = events.map((e) => (e.id === target.id ? forged : e));
  return target;
}

export function restore(sessionId: string) {
  const original = originals.get(sessionId);
  originals.delete(sessionId);
  if (original) events = events.map((e) => (e.id === original.id ? original : e));
}

export function subscribe(handlers: Handlers): () => void {
  on = handlers;
  queueMicrotask(handlers.open);
  return () => (on = undefined);
}
