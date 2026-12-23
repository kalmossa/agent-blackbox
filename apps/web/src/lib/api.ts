export type Session = {
  id: string;
  agent: string;
  cwd: string | null;
  status: 'ACTIVE' | 'ENDED';
  startedAt: string;
  lastEventAt: string;
  eventCount: number;
};

export type AgentEvent = {
  id: string;
  sessionId: string;
  type: string;
  tool: string | null;
  toolUseId: string | null;
  payload: Record<string, unknown>;
  occurredAt: string;
  offset: string;
};

async function get<T>(path: string): Promise<T> {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export const listSessions = () => get<Session[]>('/v1/sessions');
export const listEvents = (sessionId: string) =>
  get<AgentEvent[]>(`/v1/sessions/${encodeURIComponent(sessionId)}/events`);

/** `onOpen` est rappelé à chaque reconnexion, pour rattraper ce qui a été manqué. */
export function subscribe(
  onEvent: (event: AgentEvent) => void,
  onOpen: () => void,
  onDown: () => void,
): () => void {
  const source = new EventSource('/v1/stream');
  source.onmessage = (message) => onEvent(JSON.parse(message.data));
  source.onopen = onOpen;
  source.onerror = onDown;
  return () => source.close();
}
