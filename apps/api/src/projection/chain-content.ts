// Sans dépendance : la démo en ligne recalcule les mêmes empreintes dans le navigateur.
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

/** Ce que couvre l'empreinte d'un événement, empreinte précédente comprise. */
export const chainContent = (prevHash: string, e: ChainedEvent): string =>
  canonical({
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
