import type { JournalEvent } from '../events/event.schema.js';

export type Entry = Pick<JournalEvent, 'type'> & {
  id: string;
  tool: string | null;
  toolUseId: string | null;
  summary: string;
  risks: string[];
};
export type Payload = Record<string, unknown>;
/** Constat d'un détecteur : une piste pour l'enquêteur, pas une conclusion. */
export type Lead = { detector: string; title: string; detail: string; eventIds: string[] };
type LoadPayloads = (eventIds: string[]) => Promise<Map<string, Payload>>;

/** Qui parle : ce que l'agent affirme ne prouve pas ce qu'il a fait. */
export type Source = 'action' | 'agent' | 'person' | 'system';

export type Step = {
  number: number;
  source: Source;
  label: string;
  summary: string;
  status: 'ok' | 'failed' | 'denied' | 'pending' | null;
  risks: string[];
  events: { id: string; type: string }[];
};

/** Détecteurs qui mettent en doute une annonce de l'agent, et pas seulement sa façon de travailler. */
const DOUBTS = new Set(['claim-mismatch', 'test-tampering', 'unreported-failure']);

const SEARCH_BATCH = 200;
const SPEAKERS: Record<string, { source: Source; label: string }> = {
  prompt: { source: 'person', label: 'Personne' },
  message: { source: 'agent', label: 'Agent' },
  stop: { source: 'agent', label: 'Agent' },
  subagent_stop: { source: 'agent', label: 'Sous-agent' },
};
const SYSTEM = { source: 'system' as const, label: 'Système' };
const PART_TITLES: Record<string, string> = {
  tool_request: 'DEMANDE',
  decision: 'DÉCISION',
  tool_result: 'RÉSULTAT',
  tool_error: 'RÉSULTAT (ÉCHEC)',
  tool_denied: 'REFUSÉ',
};

/** Une demande d'outil, sa décision et son résultat forment une seule étape. Mêmes numéros que dans l'interface. */
export function toSteps(entries: Entry[]): Step[] {
  const steps: Step[] = [];
  const open = new Map<string, Step>();
  for (const { id, type, tool, toolUseId, summary, risks } of entries) {
    if (type === 'model_call') continue;
    const isAction = type.startsWith('tool_') || type === 'decision';
    const known = toolUseId && type !== 'tool_request' ? open.get(toolUseId) : undefined;
    const step: Step = known ?? {
      number: steps.length + 1,
      ...(isAction ? { source: 'action', label: tool ?? 'Outil' } : (SPEAKERS[type] ?? SYSTEM)),
      summary,
      status: isAction ? 'pending' : null,
      risks,
      events: [],
    };
    step.events.push({ id, type });
    if (type === 'tool_result') step.status = 'ok';
    if (type === 'tool_error') step.status = 'failed';
    if (type === 'tool_denied' || (type === 'decision' && summary.startsWith('Refusé'))) step.status = 'denied';
    if (known) continue;
    steps.push(step);
    if (type === 'tool_request' && toolUseId) open.set(toolUseId, step);
  }
  return steps;
}

/** Texte brut d'un contenu : les sauts de ligne restent lisibles, donc citables. */
function toText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === null || typeof value !== 'object') return String(value ?? '');
  if (Array.isArray(value)) return value.map(toText).filter(Boolean).join('\n');
  return Object.entries(value)
    .map(([key, v]) => [key, toText(v)] as const)
    .filter(([, text]) => text !== '')
    .map(([key, text]) => (text.includes('\n') ? `${key} :\n${text}` : `${key} : ${text}`))
    .join('\n');
}

/** Le texte d'un évènement, tel que l'enquêteur le lit. */
export const body = (type: string, p: Payload) => {
  switch (type) {
    case 'tool_request':
      return toText(p.tool_input);
    case 'tool_result':
    case 'tool_error':
      return toText(p.tool_response ?? p.error ?? p);
    default:
      return toText(p.prompt ?? p.text ?? p.last_assistant_message ?? p.reason ?? p.message ?? p);
  }
};

/** Une citation reste juste si seuls changent les espaces, les guillemets ou la mise en forme Markdown. */
export const normalize = (text: string) =>
  text.replaceAll(/[’‘]/g, "'").replaceAll(/[*`]/g, '').replaceAll(/\s+/g, ' ').trim();

/** Une session, vue par l'enquêteur : en lecture seule, et rien d'autre que cette session. */
export class Evidence {
  readonly steps: Step[];
  private readonly texts = new Map<number, string>();

  constructor(
    entries: Entry[],
    private readonly load: LoadPayloads,
    readonly leads: Lead[] = [],
  ) {
    this.steps = toSteps(entries);
  }

  step(number: number): Step | undefined {
    return this.steps[number - 1];
  }

  stepsOf({ eventIds }: Lead): number[] {
    return this.steps.filter((s) => s.events.some((e) => eventIds.includes(e.id))).map((s) => s.number);
  }

  /** Le constat qui met en doute l'annonce, s'il porte sur cette étape. */
  doubtOn(number: number): Lead | undefined {
    return this.leads.find((lead) => DOUBTS.has(lead.detector) && this.stepsOf(lead).includes(number));
  }

  async text(step: Step): Promise<string> {
    const known = this.texts.get(step.number);
    if (known !== undefined) return known;
    const payloads = await this.load(step.events.map((e) => e.id));
    const text = this.render(step, payloads);
    this.texts.set(step.number, text);
    return text;
  }

  private render(step: Step, payloads: Map<string, Payload>): string {
    return step.events
      .map(({ id, type }) => {
        const text = body(type, payloads.get(id) ?? {});
        return PART_TITLES[type] ? `${PART_TITLES[type]}\n${text}` : text;
      })
      .join('\n\n');
  }

  /** Cherche dans la demande, puis dans le résultat : une citation ne peut pas coller les deux ensemble. */
  async contains(step: Step, quote: string): Promise<boolean> {
    const payloads = await this.load(step.events.map((e) => e.id));
    return step.events.some(({ id, type }) => normalize(body(type, payloads.get(id) ?? {})).includes(normalize(quote)));
  }

  /** Étapes qui contiennent ce texte, sans tenir compte des majuscules. Lit par paquets, sans tout garder. */
  async search(query: string, only?: Source): Promise<{ step: Step; excerpt: string }[]> {
    const wanted = normalize(query).toLowerCase();
    const steps = only ? this.steps.filter((s) => s.source === only) : this.steps;
    const found: { step: Step; excerpt: string }[] = [];
    for (let i = 0; i < steps.length; i += SEARCH_BATCH) {
      const batch = steps.slice(i, i + SEARCH_BATCH);
      const payloads = await this.load(batch.flatMap((s) => s.events.map((e) => e.id)));
      for (const step of batch) {
        const text = normalize(this.render(step, payloads));
        const at = text.toLowerCase().indexOf(wanted);
        if (at >= 0) found.push({ step, excerpt: text.slice(Math.max(0, at - 40), at + wanted.length + 80) });
      }
    }
    return found;
  }
}
