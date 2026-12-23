import type { AgentEvent } from './api';

/** Une étape lisible : la demande d'outil et son résultat n'en font qu'une. */
export type Step = {
  id: string;
  label: string;
  summary: string;
  at: string;
  state: 'info' | 'running' | 'ok' | 'error';
  durationMs: number | null;
  request: unknown;
  result: unknown;
};

const LABELS: Record<string, string> = {
  session_start: 'Début de session',
  prompt: 'Consigne',
  notification: 'Notification',
  subagent_stop: 'Sous-agent terminé',
  stop: 'Réponse terminée',
  session_end: 'Fin de session',
};

const firstLine = (value: unknown) =>
  typeof value === 'string' ? (value.trim().split('\n')[0] ?? '').slice(0, 200) : '';

function summarize(event: AgentEvent): string {
  const p = event.payload;
  const input = (p.tool_input ?? {}) as Record<string, unknown>;
  if (event.type.startsWith('tool_')) {
    return firstLine(
      input.command ?? input.file_path ?? input.pattern ?? input.url ?? input.description ?? input.query,
    );
  }
  return firstLine(p.prompt ?? p.last_assistant_message ?? p.message ?? p.reason ?? p.source);
}

export function toSteps(events: AgentEvent[]): Step[] {
  const steps: Step[] = [];
  const open = new Map<string, Step>();

  for (const event of events) {
    const isResult = event.type === 'tool_result' || event.type === 'tool_error';
    const pending = isResult && event.toolUseId ? open.get(event.toolUseId) : undefined;
    const output = event.payload.tool_response ?? event.payload.error ?? null;

    if (pending) {
      pending.state = event.type === 'tool_error' ? 'error' : 'ok';
      pending.durationMs = Date.parse(event.occurredAt) - Date.parse(pending.at);
      pending.result = output;
      continue;
    }

    const isTool = event.type.startsWith('tool_');
    const step: Step = {
      id: event.id,
      label: isTool ? (event.tool ?? 'Outil') : (LABELS[event.type] ?? event.type),
      summary: summarize(event),
      at: event.occurredAt,
      state: event.type === 'tool_error' ? 'error' : event.type === 'tool_request' ? 'running' : isResult ? 'ok' : 'info',
      durationMs: null,
      request: isTool ? event.payload.tool_input : event.payload,
      result: isResult ? output : null,
    };
    steps.push(step);
    if (event.type === 'tool_request' && event.toolUseId) open.set(event.toolUseId, step);
  }
  return steps;
}
