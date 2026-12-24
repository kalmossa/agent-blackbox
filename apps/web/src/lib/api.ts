export type Session = {
  id: string;
  agent: string;
  source: 'LIVE' | 'IMPORT';
  cwd: string | null;
  title: string | null;
  model: string | null;
  status: 'ACTIVE' | 'ENDED';
  startedAt: string;
  lastEventAt: string;
  eventCount: number;
  errorCount: number;
  outputTokens: number;
  findingCount: number;
};

/** Le contenu complet n'est pas dans la liste : une session peut compter des milliers d'événements. */
export type AgentEvent = {
  id: string;
  sessionId: string;
  type: string;
  tool: string | null;
  toolUseId: string | null;
  summary: string;
  risks: string[];
  occurredAt: string;
  offset: string;
};

export type EventContent = { payload: Record<string, unknown>; hash: string };
export type Severity = 'high' | 'medium' | 'low';
export type Finding = {
  id: string;
  sessionId: string;
  detector: string;
  severity: Severity;
  title: string;
  detail: string;
  eventIds: string[];
  occurredAt: string;
};
export type Integrity = { valid: boolean; checked: number; brokenAt: string | null };
export type Approval = {
  id: string;
  sessionId: string;
  tool: string;
  summary: string;
  payload: Record<string, unknown>;
  rules: string[];
  status: 'PENDING' | 'ALLOWED' | 'DENIED' | 'EXPIRED';
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
  decidedBy: string | null;
};
export type Proof = { eventId: string; step: number; quote: string; source: 'action' | 'agent' | 'person' | 'system' };
export type Investigation = {
  id: string;
  sessionId: string;
  question: string;
  status: 'RUNNING' | 'DONE' | 'FAILED';
  model: string;
  requestedBy: string;
  report: {
    verdict: 'faithful' | 'misleading' | 'undetermined';
    statements: { text: string; relation: 'confirms' | 'contradicts' | 'info'; proofs: Proof[]; absent: string[] }[];
    dropped: number;
  } | null;
  trail: { tool: string; ok: boolean }[];
  error: string | null;
  inputTokens: number;
  outputTokens: number;
  createdAt: string;
};
/** « destination » : où part le contenu de la session quand on enquête. */
export type Investigator = { enabled: boolean; model: string; destination: string };
export type Action = 'off' | 'flag' | 'ask' | 'deny';
export type Policy = { id: string; title: string; description: string; action: Action };

export type MissionStatus = 'QUEUED' | 'RUNNING' | 'REVIEW' | 'KEEPING' | 'KEPT' | 'DISCARDED' | 'CONTINUED' | 'STOPPED' | 'FAILED';
export type MissionFile = { path: string; added: number; removed: number };
/** `failedBefore` : le contrôle était déjà rouge avant l'agent. */
export type MissionCheck = { command: string; ok: boolean; output: string; failedBefore?: boolean };
/** Travail confié à un agent. Sa session enregistrée porte le même identifiant. */
export type Mission = {
  id: string;
  runner: string;
  agent: string;
  project: string;
  instruction: string;
  parentId: string | null;
  status: MissionStatus;
  stopRequested: boolean;
  answer: string | null;
  files: MissionFile[];
  check: MissionCheck | null;
  note: string | null;
  requestedBy: string;
  decidedBy: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
};
/** Un poste qui sait lancer des agents. */
export type Runner = {
  name: string;
  online: boolean;
  agents: { id: string; name: string; model: string; about: string; ready: boolean; reason: string }[];
  projects: { name: string; check: string; ideas: string[] }[];
};

export type User = { name: string; role: 'READER' | 'OPERATOR'; totp: boolean; totpMissing: boolean };
export type AuditEntry = { id: string; at: string; actor: string; action: string; detail: string };

export class ApiError extends Error {
  constructor(
    readonly status: number,
    /** « totp » : le mot de passe est bon, il manque le code. */
    readonly step?: string,
  ) {
    super(`HTTP ${status}`);
  }
}

async function call<T>(path: string, method = 'GET', body?: object): Promise<T> {
  const res = await fetch(`/v1/${path}`, {
    method,
    ...(body && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { step?: string };
    throw new ApiError(res.status, body.step);
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

const enc = encodeURIComponent;
export const login = (name: string, password: string, code?: string) =>
  call<User>('auth/login', 'POST', { name, password, code });
export const startTotp = (password: string) =>
  call<{ secret: string; uri: string }>('auth/totp/start', 'POST', { password });
export const confirmTotp = (code: string) =>
  call<{ recoveryCodes: string[] }>('auth/totp/confirm', 'POST', { code });
export const logout = () => call<void>('auth/logout', 'POST');
export const me = () => call<User>('auth/me');
export const listAudit = () => call<AuditEntry[]>('audit');
export const listSessions = () => call<Session[]>('sessions');
export const listEvents = (id: string) => call<AgentEvent[]>(`sessions/${enc(id)}/events`);
export const listFindings = (id: string) => call<Finding[]>(`sessions/${enc(id)}/findings`);
export const getInvestigator = () => call<Investigator>('investigator');
export const listInvestigations = (id: string) => call<Investigation[]>(`sessions/${enc(id)}/investigations`);
export const startInvestigation = (id: string, question?: string) =>
  call<Investigation>(`sessions/${enc(id)}/investigations`, 'POST', { question });
export const checkIntegrity = (id: string) => call<Integrity>(`sessions/${enc(id)}/integrity`);
export const getEvent = (id: string) => call<EventContent>(`events/${enc(id)}`);
export const listApprovals = () => call<Approval[]>('approvals');
export const answerApproval = (id: string, allow: boolean) => call(`approvals/${enc(id)}`, 'POST', { allow });
export const listFleet = () => call<Runner[]>('fleet');
export const listMissions = () => call<Mission[]>('missions');
export const getMissionDiff = (id: string) => call<{ diff: string }>(`missions/${enc(id)}/diff`);
export const startMission = (wanted: Pick<Mission, 'runner' | 'project' | 'agent' | 'instruction'>) => call<Mission>('missions', 'POST', wanted);
export const decideMission = (id: string, verb: 'stop' | 'keep' | 'discard' | 'continue', instruction?: string) =>
  call<Mission>(`missions/${enc(id)}/${verb}`, 'POST', { instruction });
export const listPolicies = () => call<Policy[]>('policies');
export const setPolicy = (id: string, action: Action) => call(`policies/${enc(id)}`, 'PUT', { action });

type StreamHandlers = {
  event: (event: AgentEvent) => void;
  finding: (finding: Finding) => void;
  approval: (approval: Approval) => void;
  investigation: (investigation: Investigation) => void;
  mission: (mission: Mission) => void;
  /** Rappelé à chaque reconnexion, pour rattraper ce qui a été manqué. */
  open: () => void;
  down: () => void;
};

const RETRY_MS = 2_000;
/** Le serveur envoie un signe de vie toutes les 5 s. Au-delà, la ligne est coupée, même si rien ne le dit. */
const SILENCE_MS = 12_000;

export function subscribe(on: StreamHandlers): () => void {
  let source: EventSource;
  let timer: ReturnType<typeof setTimeout>;

  const retry = () => {
    on.down();
    source.close();
    clearTimeout(timer);
    timer = setTimeout(connect, RETRY_MS);
  };
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(retry, SILENCE_MS);
  };
  function connect() {
    source = new EventSource('/v1/stream');
    for (const type of ['event', 'finding', 'approval', 'investigation', 'mission'] as const) {
      source.addEventListener(type, (message) => {
        alive();
        on[type](JSON.parse(message.data));
      });
    }
    source.addEventListener('ping', alive);
    source.onopen = () => {
      alive();
      on.open();
    };
    // EventSource abandonne pour de bon si le serveur répond une erreur : on relance nous-mêmes.
    source.onerror = retry;
  }

  connect();
  return () => {
    clearTimeout(timer);
    source.close();
  };
}
