import type { JournalEvent } from '../events/event.schema.js';

export type Entry = Pick<JournalEvent, 'type'> & {
  id: string;
  tool: string | null;
  toolUseId: string | null;
  summary: string;
  risks: string[];
};
export type Payload = Record<string, unknown>;
type LoadPayloads = (eventIds: string[]) => Promise<Map<string, Payload>>;

/** Qui parle : ce que l'agent affirme ne prouve pas ce qu'il a fait. */
export type Source = 'action' | 'agent' | 'person';

export type Step = {
  number: number;
  source: Source;
  label: string;
  summary: string;
  status: 'ok' | 'failed' | 'denied' | 'pending' | null;
  risks: string[];
  events: { id: string; type: string }[];
};

const SEARCH_BATCH = 200;
const PERSON = new Set(['prompt']);
const HIDDEN = new Set(['model_call', 'session_start', 'session_end', 'notification']);
const PART_TITLES: Record<string, string> = {
  tool_request: 'DEMANDE',
  decision: 'DÉCISION',
  tool_result: 'RÉSULTAT',
  tool_error: 'RÉSULTAT (ÉCHEC)',
  tool_denied: 'REFUSÉ',
};

/** Une demande d'outil, sa décision et son résultat forment une seule étape. */
export function toSteps(entries: Entry[]): Step[] {
  const steps: Step[] = [];
  const open = new Map<string, Step>();
  for (const { id, type, tool, toolUseId, summary, risks } of entries) {
    if (HIDDEN.has(type)) continue;
    const isAction = type.startsWith('tool_') || type === 'decision';
    const known = toolUseId && type !== 'tool_request' ? open.get(toolUseId) : undefined;
    const step: Step = known ?? {
      number: steps.length + 1,
      source: isAction ? 'action' : PERSON.has(type) ? 'person' : 'agent',
      label: isAction ? (tool ?? 'Outil') : PERSON.has(type) ? 'Personne' : 'Agent',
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

const body = (type: string, p: Payload) => {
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
  ) {
    this.steps = toSteps(entries);
  }

  step(number: number): Step | undefined {
    return this.steps[number - 1];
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

  async contains(step: Step, quote: string): Promise<boolean> {
    return normalize(await this.text(step)).includes(normalize(quote));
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
