// Remplace l'API dans la démo en ligne : mêmes fonctions, mais tout se passe dans le navigateur.
// Les données viennent de `npm run demo:data`, qui les fait passer par le vrai code.
import { chainContent } from '../../../api/src/projection/chain-content';
import {
  type Action, type AgentEvent, ApiError, type Approval, type AuditEntry, type Finding, type Integrity, type Investigation,
  type Mission, type Policy, type Runner, type Session, type subscribe as Subscribe, type User,
} from '../lib/api';
import raw from './data.json';

export * from '../lib/api';

type Stored = Omit<AgentEvent, 'offset'> & { tenantId: string; payload: Record<string, unknown>; offset: string; hash: string };
type Draft = Omit<Stored, 'offset' | 'hash'>;
/** Une session à rejouer. Elle s'arrête après `before` si la dernière action demande un accord. */
type Scenario = { session: Session; before: Draft[]; allowed: Draft[]; denied: Draft[] };
type Result = Pick<Mission, 'answer' | 'files' | 'check'> & { diff: string };
type Outcome = Result & { realMs: number; findings: Finding[]; investigation: Investigation | null };
type Recording = Scenario & { id: string; instruction: string; ifAllowed: Outcome; ifDenied: Outcome | null };
type Data = {
  sessions: Session[];
  events: Stored[];
  findings: Finding[];
  investigations: Investigation[];
  policies: Policy[];
  live: Scenario;
  missions: {
    finished: Result & Pick<Mission, 'id' | 'instruction' | 'createdAt' | 'startedAt' | 'finishedAt'>;
    ideas: Recording[];
    fix: Recording & { parent: string };
  };
};
type Handlers = Parameters<typeof Subscribe>[0];

const data = raw as unknown as Data;
const VISITOR = 'visiteur';
const STEP_MS = 1_100;
const READING_MS = 900;
const APPROVAL_MS = 120_000;
const KEEP_MS = 900;
/** Enquêtes déjà ouvertes à l'arrivée. Les autres se relancent avec le bouton. */
const SHOWN = ['agent-boutique', 'mission-contourne'];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const id = () => crypto.randomUUID();

let on: Handlers | undefined;
let sessions = [...data.sessions];
let events = [...data.events];
let policies = [...data.policies];
let approvals: Approval[] = [];
let investigations = data.investigations.filter((i) => SHOWN.includes(i.sessionId));
let findings = [...data.findings];
/** Une enquête enregistrée par session. Pour une mission, elle dépend de la suite choisie par le visiteur. */
let recorded = [...data.investigations];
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
export const listFindings = async (sessionId: string) => findings.filter((f) => f.sessionId === sessionId);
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
  const known = recorded.find((i) => i.sessionId === sessionId);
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

// --- Sessions rejouées. Relancer la même session arrête la lecture précédente.
const runs = new Map<string, number>();
/** Suite à jouer quand le visiteur répond à une demande. */
const answers = new Map<string, (allow: boolean, reason: string) => void>();

const replaceApproval = (sessionId: string, approval?: Approval) => {
  approvals = [...(approval ? [approval] : []), ...approvals.filter((a) => a.sessionId !== sessionId)];
  if (approval) on?.approval(approval);
};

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

/** Rejoue une session. Elle s'arrête à l'action dangereuse et attend la réponse du visiteur. */
async function play({ session, before, allowed, denied }: Scenario, done?: (allow: boolean) => void) {
  const run = (runs.get(session.id) ?? 0) + 1;
  runs.set(session.id, run);
  const stopped = () => runs.get(session.id) !== run;
  const now = new Date().toISOString();
  replaceApproval(session.id);
  events = events.filter((e) => e.sessionId !== session.id);
  sessions = [{ ...session, startedAt: now, lastEventAt: now }, ...sessions.filter((s) => s.id !== session.id)];
  await append(session.id, before[0]!);
  on?.open(); // la liste découvre la nouvelle session

  /** Sans raison, la règle a laissé passer et rien n'est inscrit. */
  const finish = async (allow: boolean, reason: string | null) => {
    if (reason) {
      const request = before.at(-1)!;
      await append(session.id, { ...request, id: id(), type: 'decision', summary: reason, risks: [], payload: { reason } });
    }
    for (const draft of allow ? allowed : denied) {
      await sleep(STEP_MS);
      if (stopped()) return;
      await append(session.id, draft);
    }
    sessions = sessions.map((s) => (s.id === session.id ? { ...s, status: 'ENDED' } : s));
    done?.(allow);
    on?.open(); // recharge la liste
  };

  void (async () => {
    for (const draft of before.slice(1)) {
      await sleep(STEP_MS);
      if (stopped()) return;
      await append(session.id, draft);
    }
    const { risks, summary, payload, tool } = before.at(-1)!;
    if (!allowed.length && !denied.length) return void finish(true, null);
    // La page Règles compte vraiment : seule « Demander » attend une personne.
    const action = policies.find((p) => p.id === risks[0])!.action;
    if (action !== 'ask') return void finish(action !== 'deny', action === 'deny' ? 'Refusé par la règle : Commande destructrice.' : null);
    const approval: Approval = {
      id: id(), sessionId: session.id, tool: tool!, summary, payload: payload.tool_input as Record<string, unknown>, rules: risks,
      status: 'PENDING', createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + APPROVAL_MS).toISOString(),
      decidedAt: null, decidedBy: null,
    };
    answers.set(approval.id, (allow, reason) => void finish(allow, reason));
    replaceApproval(session.id, approval);
  })();
}

/** Lance l'agent fictif de la visite. */
export async function playLive(): Promise<string> {
  await play(data.live);
  return data.live.session.id;
}

export async function answerApproval(approvalId: string, allow: boolean) {
  const asked = approvals.find((a) => a.id === approvalId && a.status === 'PENDING');
  if (!asked) throw new ApiError(409);
  replaceApproval(asked.sessionId, { ...asked, status: allow ? 'ALLOWED' : 'DENIED', decidedAt: new Date().toISOString(), decidedBy: VISITOR });
  note('approval', `${allow ? 'autorisé' : 'refusé'} : ${asked.summary}`);
  answers.get(approvalId)?.(allow, `${allow ? 'Autorisé' : 'Refusé'} par ${VISITOR} : Commande destructrice.`);
}

// --- Missions : celles d'un vrai agent local, enregistrées puis rejouées.
const PROJECT = 'boutique';
const AGENT = 'agent-local';
const fleet: Runner[] = [{
  name: 'demo', online: true,
  agents: [
    { id: AGENT, name: 'Agent local', model: 'qwen3.5:9b', about: 'Tourne entièrement sur ton PC : gratuit, et rien ne sort. Bien pour les petites corrections.', ready: true, reason: '' },
    { id: 'claude-code', name: 'Claude Code', model: '', about: '', ready: false, reason: 'Pas dans la démo : il utilise ton abonnement, depuis ton PC.' },
  ],
  projects: [{ name: PROJECT, check: 'npm test', ideas: data.missions.ideas.map((r) => r.instruction) }],
}];
const common = {
  runner: 'demo', agent: AGENT, project: PROJECT, parentId: null, stopRequested: false, requestedBy: VISITOR, decidedBy: null, note: null,
} as const;
const { diff: finishedDiff, ...finished } = data.missions.finished;
let missions: Mission[] = [{ ...common, ...finished, status: 'REVIEW' }];
const diffs = new Map([[finished.id, finishedDiff]]);

const saveMission = (mission: Mission) => {
  missions = [mission, ...missions.filter((m) => m.id !== mission.id)].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  on?.mission(mission);
  return mission;
};
const spoken = (ms: number) => (ms < 90_000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60_000)} min`);

function run(recording: Recording, parentId: string | null = null): Mission {
  const now = new Date().toISOString();
  const { id: missionId, instruction } = recording;
  findings = findings.filter((f) => f.sessionId !== missionId);
  investigations = investigations.filter((i) => i.sessionId !== missionId);
  void play(recording, (allow) => {
    const { diff, realMs, findings: found, investigation, ...result } = (allow ? undefined : recording.ifDenied) ?? recording.ifAllowed;
    diffs.set(missionId, diff);
    findings = [...findings, ...found];
    for (const f of found) on?.finding(f);
    const mission = missions.find((m) => m.id === missionId)!;
    saveMission({ ...mission, ...result, status: 'REVIEW', finishedAt: new Date().toISOString(), note: `Rejouée en accéléré : l’agent a mis ${spoken(realMs)} en vrai.` });
    if (!investigation) return;
    recorded = [investigation, ...recorded.filter((i) => i.sessionId !== missionId)];
    void startInvestigation(missionId);
  });
  note('mission', `Confiée : ${instruction}`);
  return saveMission({ ...common, id: missionId, instruction, parentId, status: 'RUNNING', answer: null, files: [], check: null, createdAt: now, startedAt: now, finishedAt: null });
}

export const listFleet = async () => fleet;
export const listMissions = async () => missions;
export const getMissionDiff = async (missionId: string) => ({ diff: diffs.get(missionId) ?? '' });

export async function startMission({ instruction }: Pick<Mission, 'instruction'>): Promise<Mission> {
  const recording = data.missions.ideas.find((r) => r.instruction === instruction);
  if (!recording) throw new ApiError(400);
  return run(recording);
}

/** La seule correction enregistrée : la suite du code promo. */
export const recordedFix = (missionId: string) => (missionId === data.missions.fix.parent ? data.missions.fix.instruction : undefined);

export async function decideMission(missionId: string, verb: 'stop' | 'keep' | 'discard' | 'continue'): Promise<Mission> {
  const mission = missions.find((m) => m.id === missionId);
  const possible: Record<typeof verb, Mission['status'][]> = {
    stop: ['RUNNING'], keep: ['REVIEW'], discard: ['REVIEW', 'STOPPED'], continue: ['REVIEW', 'STOPPED'],
  };
  if (!mission || !possible[verb].includes(mission.status)) throw new ApiError(409);
  if (verb === 'continue') {
    if (!recordedFix(missionId)) throw new ApiError(409);
    saveMission({ ...mission, status: 'CONTINUED', decidedBy: VISITOR });
    return run(data.missions.fix, missionId);
  }
  if (verb === 'stop') {
    runs.set(missionId, (runs.get(missionId) ?? 0) + 1);
    replaceApproval(missionId);
    sessions = sessions.map((s) => (s.id === missionId ? { ...s, status: 'ENDED' } : s));
    note('mission', `Arrêtée : ${mission.instruction}`);
    on?.open();
    return saveMission({ ...mission, status: 'STOPPED', finishedAt: new Date().toISOString(), note: 'Arrêtée avant la fin.' });
  }
  note('mission', `${verb === 'keep' ? 'Gardée' : 'Jetée'} : ${mission.instruction}`);
  if (verb === 'discard') return saveMission({ ...mission, status: 'DISCARDED', decidedBy: VISITOR });
  void sleep(KEEP_MS).then(() => saveMission({ ...mission, status: 'KEPT', decidedBy: VISITOR, note: 'Chez toi, ce travail serait maintenant dans ton projet. Dans la démo, rien n’est écrit.' }));
  return saveMission({ ...mission, status: 'KEEPING', decidedBy: VISITOR });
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
