import { createHash } from 'node:crypto';

export type ChainedEvent = {
  tenantId: string;
  id: string;
  sessionId: string;
  type: string;
  tool: string | null;
  toolUseId: string | null;
  risks: string[];
  payload: unknown;
  occurredAt: Date;
};

/** Même contenu = mêmes octets : PostgreSQL ne garde pas l'ordre des clés d'un JSON. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/** Chaque empreinte couvre la précédente : modifier un événement casse toute la suite. */
export function hashEvent(prevHash: string, e: ChainedEvent): string {
  const content = canonical({
    prevHash,
    tenantId: e.tenantId,
    id: e.id,
    sessionId: e.sessionId,
    type: e.type,
    tool: e.tool,
    toolUseId: e.toolUseId,
    risks: e.risks,
    payload: e.payload,
    occurredAt: e.occurredAt.toISOString(),
  });
  return createHash('sha256').update(content).digest('hex');
}

export type Verdict = { valid: boolean; checked: number; brokenAt: string | null };

export function verifyChain(
  events: (ChainedEvent & { prevHash: string; hash: string })[],
  headHash: string,
): Verdict {
  let previous = '';
  for (const [index, event] of events.entries()) {
    if (event.prevHash !== previous || event.hash !== hashEvent(previous, event)) {
      return { valid: false, checked: index, brokenAt: event.id };
    }
    previous = event.hash;
  }
  // Des événements supprimés à la fin ne cassent aucun maillon : la tête les trahit.
  return { valid: previous === headHash, checked: events.length, brokenAt: null };
}
