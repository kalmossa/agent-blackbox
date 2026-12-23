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
};
export type Action = 'off' | 'flag' | 'ask' | 'deny';
export type Policy = { id: string; title: string; description: string; action: Action };

async function call<T>(path: string, method = 'GET', body?: object): Promise<T> {
  const res = await fetch(`/v1/${path}`, {
    method,
    ...(body && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const enc = encodeURIComponent;
export const listSessions = () => call<Session[]>('sessions');
export const listEvents = (id: string) => call<AgentEvent[]>(`sessions/${enc(id)}/events`);
export const listFindings = (id: string) => call<Finding[]>(`sessions/${enc(id)}/findings`);
export const checkIntegrity = (id: string) => call<Integrity>(`sessions/${enc(id)}/integrity`);
export const getEvent = (id: string) => call<EventContent>(`events/${enc(id)}`);
export const listApprovals = () => call<Approval[]>('approvals');
export const answerApproval = (id: string, allow: boolean) => call(`approvals/${enc(id)}`, 'POST', { allow });
export const listPolicies = () => call<Policy[]>('policies');
export const setPolicy = (id: string, action: Action) => call(`policies/${enc(id)}`, 'PUT', { action });

type StreamHandlers = {
  event: (event: AgentEvent) => void;
  finding: (finding: Finding) => void;
  approval: (approval: Approval) => void;
  /** Rappelé à chaque reconnexion, pour rattraper ce qui a été manqué. */
  open: () => void;
  down: () => void;
};

export function subscribe(on: StreamHandlers): () => void {
  const source = new EventSource('/v1/stream');
  for (const type of ['event', 'finding', 'approval'] as const) {
    source.addEventListener(type, (message) => on[type](JSON.parse(message.data)));
  }
  source.onopen = on.open;
  source.onerror = on.down;
  return () => source.close();
}
