import type { AgentEvent } from './api';

/** Les pistes du ruban, de haut en bas. */
export const LANES = ['Échanges', 'Commandes', 'Fichiers', 'Lecture', 'Autres'] as const;
export type StepState = 'info' | 'running' | 'ok' | 'error' | 'denied';

/** Une étape lisible : la demande d'outil, la décision et le résultat n'en font qu'une. */
export type Step = {
  id: string;
  resultId: string | null;
  eventIds: string[];
  type: string;
  tool: string | null;
  label: string;
  summary: string;
  at: string;
  lane: number;
  state: StepState;
  durationMs: number | null;
  risks: string[];
  decision: string | null;
};

const LABELS: Record<string, string> = {
  session_start: 'Début',
  prompt: 'Consigne',
  message: 'Agent',
  notification: 'Notification',
  subagent_stop: 'Sous-agent terminé',
  stop: 'Réponse',
  session_end: 'Fin',
};
const TOOL_LANES: Record<string, number> = {
  Bash: 1, PowerShell: 1, Edit: 2, Write: 2, MultiEdit: 2, NotebookEdit: 2, Read: 3, Grep: 3, Glob: 3,
};

const TOOL_LABELS: Record<string, string> = {
  Bash: 'Commande', PowerShell: 'Commande', Edit: 'Modifie', MultiEdit: 'Modifie', NotebookEdit: 'Modifie', Write: 'Écrit',
  Read: 'Lit', Grep: 'Cherche', Glob: 'Liste',
};

/** Un nom courant pour les outils connus ; sinon `mcp__Claude_Browser__navigate` se lit mieux « navigate ». */
const toolName = (tool: string | null) => TOOL_LABELS[tool ?? ''] ?? (tool?.split('__').at(-1) || 'Outil');

export function toSteps(events: AgentEvent[]): Step[] {
  const steps: Step[] = [];
  const open = new Map<string, Step>();

  for (const event of events) {
    if (event.type === 'model_call') continue; // résumé dans l'en-tête, pas une action
    const pending = event.toolUseId ? open.get(event.toolUseId) : undefined;
    if (pending && event.type !== 'tool_request') {
      pending.eventIds.push(event.id);
      if (event.type === 'decision') {
        pending.decision = event.summary;
        // Un refus n'a pas de résultat : l'outil n'a pas tourné.
        if (event.summary.startsWith('Refusé')) pending.state = 'denied';
      } else {
        pending.state = event.type === 'tool_error' ? 'error' : event.type === 'tool_denied' ? 'denied' : 'ok';
        pending.durationMs = Math.max(0, Date.parse(event.occurredAt) - Date.parse(pending.at));
        pending.resultId = event.id;
      }
      continue;
    }

    const isTool = event.type.startsWith('tool_') || event.type === 'decision';
    const step: Step = {
      id: event.id,
      resultId: null,
      eventIds: [event.id],
      type: event.type,
      tool: event.tool,
      label: isTool ? toolName(event.tool) : (LABELS[event.type] ?? event.type),
      summary: event.summary || (event.tool === 'Glob' ? 'les fichiers du projet' : ''),
      at: event.occurredAt,
      lane: isTool ? (TOOL_LANES[event.tool ?? ''] ?? 4) : 0,
      state: event.type === 'tool_error' ? 'error' : event.type === 'tool_request' ? 'running' : 'info',
      durationMs: null,
      risks: event.risks,
      decision: null,
    };
    steps.push(step);
    if (event.type === 'tool_request' && event.toolUseId) open.set(event.toolUseId, step);
  }
  return steps;
}

/** Position de l'étape qui contient chaque événement, pour relier un constat à ses preuves. */
export function indexByEvent(steps: Step[]): Map<string, number> {
  return new Map(steps.flatMap((step, i) => step.eventIds.map((id) => [id, i] as const)));
}
