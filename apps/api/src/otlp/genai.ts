import { createHash } from 'node:crypto';
import { type IncomingEvent, incomingEventSchema } from '../events/event.schema.js';
import type { Attributes, Span } from './decode.js';

/**
 * Traduit les traces d'un agent en événements de la boîte noire.
 * Suit la convention « gen_ai » d'OpenTelemetry, avec les écarts constatés dans de vraies traces LangGraph (OpenLLMetry).
 */

type Part = { type?: string; content?: unknown };
type Message = { role?: string; parts?: Part[]; content?: unknown };
type Draft = Pick<IncomingEvent, 'type' | 'payload'> & { key: string; at: bigint; tool?: string; toolUseId?: string };

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined);

/** Beaucoup d'attributs structurés arrivent en texte JSON. */
function parsed(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

/** Même contenu, même identifiant : un envoi répété après une coupure ne crée pas de doublon. */
function stableId(...parts: string[]): string {
  const h = createHash('sha256').update(JSON.stringify(parts)).digest('hex');
  const variant = ((parseInt(h[16]!, 16) & 3) | 8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const conversation = (a: Attributes) =>
  text(a['gen_ai.conversation.id']) ?? text(a['session.id']) ?? text(a['traceloop.association.properties.thread_id']);

const messages = (value: unknown): Message[] => {
  const list = parsed(value);
  return Array.isArray(list) ? list.filter(isObject) : [];
};
const wordsOf = ({ parts, content }: Message) =>
  Array.isArray(parts)
    ? parts.filter((p) => isObject(p) && p.type === 'text').map((p) => String(p.content ?? '')).join('\n').trim()
    : (text(content) ?? '').trim();

/** LangChain emballe les paramètres : `{ inputs: { … }, metadata: { … } }`. Seul `inputs` a été demandé par l'agent. */
function toolInput(value: unknown): Record<string, unknown> {
  const input = parsed(value);
  if (!isObject(input)) return input === undefined ? {} : { input };
  if ('input_str' in input) return isObject(input.inputs) ? input.inputs : { input: input.input_str };
  return input;
}

/** LangChain emballe aussi le résultat, et y cache l'échec : la trace, elle, se dit réussie. */
function toolOutput(value: unknown): { output: unknown; failed: boolean } {
  const result = parsed(value);
  const message = isObject(result) && isObject(result.output) ? result.output.kwargs : undefined;
  if (!isObject(message) || !('content' in message)) return { output: result ?? '', failed: false };
  return { output: parsed(message.content), failed: message.status === 'error' };
}

function modelCall({ attributes: a, spanId, start, end, error }: Span): Draft[] {
  const drafts: Draft[] = [];
  const asked = messages(a['gen_ai.input.messages']).filter((m) => m.role === 'user');
  const prompt = asked.length ? wordsOf(asked.at(-1)!) : '';
  // Chaque appel renvoie toute la conversation : la clé ne dépend que du rang et du texte de la consigne.
  if (prompt) drafts.push({ key: `prompt:${asked.length}:${prompt}`, type: 'prompt', at: start, payload: { prompt } });

  const names = [a['gen_ai.response.model'], a['gen_ai.request.model'], a['traceloop.association.properties.ls_model_name']];
  drafts.push({
    key: `${spanId}:model`,
    type: 'model_call',
    at: end,
    payload: {
      model: names.map(text).find((name) => name && name !== 'unknown') ?? '',
      inputTokens: Number(a['gen_ai.usage.input_tokens']) || 0,
      outputTokens: Number(a['gen_ai.usage.output_tokens']) || 0,
    },
  });
  if (error !== null) {
    drafts.push({ key: `${spanId}:error`, type: 'notification', at: end, payload: { message: `Le modèle a échoué : ${error}` } });
  }

  const answers = messages(a['gen_ai.output.messages']);
  const words = answers.map(wordsOf).filter(Boolean).join('\n');
  const acts = answers.some((m) => m.parts?.some?.((p) => p?.type === 'tool_call'));
  if (words) {
    drafts.push({
      key: `${spanId}:text`,
      at: end,
      // Sans outil à lancer, l'agent rend la main : c'est sa réponse.
      ...(acts ? { type: 'message', payload: { text: words } } : { type: 'stop', payload: { last_assistant_message: words } }),
    });
  }
  return drafts;
}

function toolCall({ attributes: a, spanId, name, start, end, error }: Span): Draft[] {
  const { output, failed } = toolOutput(a['gen_ai.tool.call.result']);
  const common = {
    tool: text(a['gen_ai.tool.name']) ?? name,
    toolUseId: text(a['gen_ai.tool.call.id']) ?? text(a['traceloop.association.properties.lc_tool_call_id']) ?? spanId,
  };
  return [
    { ...common, key: `${spanId}:request`, type: 'tool_request', at: start, payload: { tool_input: toolInput(a['gen_ai.tool.call.arguments']) } },
    error !== null || failed
      ? { ...common, key: `${spanId}:result`, type: 'tool_error', at: end, payload: { error: error ?? output } }
      : { ...common, key: `${spanId}:result`, type: 'tool_result', at: end, payload: { tool_response: output } },
  ];
}

function translate(span: Span): Draft[] {
  switch (span.attributes['gen_ai.operation.name']) {
    case 'chat':
    case 'generate_content':
    case 'text_completion':
      return modelCall(span);
    case 'execute_tool':
      return toolCall(span);
    case 'invoke_agent':
      return span.isRoot ? [{ key: `${span.spanId}:end`, type: 'session_end', at: span.end, payload: { reason: span.error ?? 'other' } }] : [];
    default:
      return []; // requête HTTP, base de données… : utile ailleurs, pas ici
  }
}

/** Rend les événements dans l'ordre, et le nombre de ceux qui ne respectent pas nos limites. */
export function toEvents(spans: Span[]): { events: IncomingEvent[]; rejected: number } {
  // Certaines étapes ne disent pas à quelle conversation elles appartiennent : une voisine de la même trace le sait.
  const known = new Map<string, string>();
  for (const { traceId, attributes } of spans) {
    const id = conversation(attributes);
    if (id && !known.has(traceId)) known.set(traceId, id);
  }
  const drafts = spans.flatMap((span) => {
    const sessionId = conversation(span.attributes) ?? known.get(span.traceId) ?? span.traceId;
    const agent = text(span.attributes['gen_ai.agent.name']) ?? (span.service || 'opentelemetry');
    return translate(span).map((draft) => ({ ...draft, sessionId, agent }));
  });
  drafts.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));

  const events = new Map<string, IncomingEvent>();
  let rejected = 0;
  for (const { key, at, ...rest } of drafts) {
    const occurredAt = new Date(Number(at / 1_000_000n));
    const event = incomingEventSchema.safeParse({
      ...rest,
      id: stableId(rest.sessionId, key),
      occurredAt: Number.isNaN(occurredAt.getTime()) ? '' : occurredAt.toISOString(),
    });
    if (!event.success) rejected += 1;
    else if (!events.has(event.data.id)) events.set(event.data.id, event.data);
  }
  return { events: [...events.values()], rejected };
}
