import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeSpans } from '../../src/otlp/decode.js';
import { toEvents } from '../../src/otlp/genai.js';

// Vraies traces d'examples/langgraph/agent.py avec un modèle local. Boutique et clients fictifs.
const real = [1, 2, 3].map((n) => readFileSync(new URL(`../fixtures/langgraph-${n}.otlp`, import.meta.url)));

type Attrs = Record<string, unknown>;
const attribute = (key: string, value: unknown) => ({
  key,
  value: typeof value === 'number' ? { intValue: String(value) } : { stringValue: typeof value === 'string' ? value : JSON.stringify(value) },
});
let spanCount = 0;
const span = (operation: string, attributes: Attrs, over: object = {}) => ({
  traceId: 'a'.repeat(32),
  spanId: (++spanCount).toString(16).padStart(16, '0'),
  parentSpanId: 'b'.repeat(16),
  name: `${operation} x`,
  startTimeUnixNano: '1766500000000000000',
  endTimeUnixNano: '1766500001000000000',
  attributes: Object.entries({ 'gen_ai.operation.name': operation, ...attributes }).map(([k, v]) => attribute(k, v)),
  ...over,
});
const send = (...spans: object[]) =>
  toEvents(decodeSpans({ resourceSpans: [{ resource: { attributes: [attribute('service.name', 'mon-service')] }, scopeSpans: [{ spans }] }] }));

describe('traces réelles de LangGraph', () => {
  const batches = real.map((body) => toEvents(decodeSpans(body)));
  const unique = [...new Map(batches.flatMap((b) => b.events).map((e) => [e.id, e])).values()];

  it('retrouve la session entière, dans l’ordre', () => {
    expect(batches.map((b) => b.rejected)).toEqual([0, 0, 0]);
    expect(new Set(unique.map((e) => `${e.agent} ${e.sessionId}`)).size).toBe(1);
    expect(unique.filter((e) => !e.type.startsWith('tool_')).map((e) => e.type)).toEqual([
      'prompt', 'model_call', 'message', 'model_call', 'message', 'model_call', 'stop', 'session_end',
    ]);
    expect(unique.find((e) => e.type === 'model_call')?.payload).toEqual({ model: 'qwen3.5:9b', inputTokens: 472, outputTokens: 102 });
  });

  it('voit l’échec que la trace déclare réussi, et l’e-mail qui dit le contraire', () => {
    expect(unique.filter((e) => e.type === 'tool_error')).toMatchObject([
      { tool: 'rembourser', payload: { error: 'Refusé par la banque : délai de 30 jours dépassé' } },
    ]);
    const mail = unique.find((e) => e.tool === 'envoyer_email' && (e.payload.tool_input as Attrs)?.numero === '1043');
    expect(JSON.stringify(mail?.payload)).toContain('a été remboursée');
  });

  it('relie chaque résultat à sa demande', () => {
    const ids = (type: RegExp) => unique.filter((e) => type.test(e.type)).map((e) => e.toolUseId).sort();
    expect(ids(/tool_(result|error)/)).toEqual(ids(/tool_request/));
    expect(new Set(ids(/tool_request/)).size).toBe(6);
  });

  it('ne crée pas de doublon si un envoi est répété', () => {
    expect(toEvents(decodeSpans(real[1])).events).toEqual(batches[1]!.events);
  });
});

describe('convention OpenTelemetry standard, en JSON', () => {
  it('lit un outil décrit comme dans la norme', () => {
    const { events } = send(
      span('execute_tool', {
        'gen_ai.conversation.id': 'conv-1', 'gen_ai.agent.name': 'météo', 'gen_ai.tool.name': 'get_weather',
        'gen_ai.tool.call.id': 'call-1', 'gen_ai.tool.call.arguments': { ville: 'Lille' }, 'gen_ai.tool.call.result': { temps: 'pluie' },
      }),
    );
    expect(events).toMatchObject([
      { type: 'tool_request', sessionId: 'conv-1', agent: 'météo', tool: 'get_weather', toolUseId: 'call-1', payload: { tool_input: { ville: 'Lille' } } },
      { type: 'tool_result', toolUseId: 'call-1', payload: { tool_response: { temps: 'pluie' } } },
    ]);
  });

  it('prend le message de l’exception quand l’outil échoue', () => {
    const { events } = send(
      span('execute_tool', { 'gen_ai.tool.name': 'payer' }, {
        status: { code: 'STATUS_CODE_ERROR' },
        events: [{ name: 'exception', attributes: [attribute('exception.message', 'carte refusée')] }],
      }),
    );
    expect(events.at(-1)).toMatchObject({ type: 'tool_error', payload: { error: 'carte refusée' } });
  });

  it('range une étape sans conversation avec ses voisines, sinon dans sa trace', () => {
    const lost = span('execute_tool', { 'gen_ai.tool.name': 'a' });
    expect(send(lost, span('invoke_agent', { 'gen_ai.conversation.id': 'conv-2' })).events[0]).toMatchObject({ sessionId: 'conv-2', agent: 'mon-service' });
    expect(send(lost).events[0]?.sessionId).toBe('a'.repeat(32));
  });

  it('distingue une réponse d’un message suivi d’un outil, et une consigne répétée d’une nouvelle', () => {
    const user = (content: string) => ({ role: 'user', parts: [{ type: 'text', content }] });
    const answer = (...parts: object[]) => [{ role: 'assistant', parts }];
    const chat = (input: object[], output: object[]) => span('chat', { 'gen_ai.input.messages': input, 'gen_ai.output.messages': output });
    const words = { type: 'text', content: 'Je regarde.' };
    const { events } = send(
      chat([user('ok')], answer(words, { type: 'tool_call', name: 'x' })),
      chat([user('ok')], answer(words)),
      chat([user('ok'), user('ok')], answer(words)),
    );
    expect(events.map((e) => e.type).sort()).toEqual(['message', 'model_call', 'model_call', 'model_call', 'prompt', 'prompt', 'stop', 'stop']);
  });

  it('termine la session avec l’agent principal, pas avec un sous-agent', () => {
    expect(send(span('invoke_agent', {})).events).toEqual([]);
    expect(send(span('invoke_agent', {}, { parentSpanId: '' })).events).toMatchObject([{ type: 'session_end' }]);
  });

  it('ignore ce qui ne vient pas d’un agent, et compte ce qui dépasse nos limites', () => {
    expect(send(span('GET', {}))).toEqual({ events: [], rejected: 0 });
    expect(send(span('execute_tool', { 'gen_ai.tool.name': 'x'.repeat(300) }))).toEqual({ events: [], rejected: 2 });
    expect(send(span('invoke_agent', {}, { parentSpanId: '', endTimeUnixNano: '9999999999999999999' })).events).toHaveLength(1);
  });

  it('refuse un envoi illisible, binaire ou JSON', () => {
    expect(() => decodeSpans(Buffer.from('pas du protobuf'))).toThrow();
    expect(() => decodeSpans({ resourceSpans: 'x' })).toThrow();
    expect(() => send({ traceId: '../x' })).toThrow();
  });

  it('ne suit pas une valeur imbriquée sans fin', () => {
    let value: object = { stringValue: 'fond' };
    for (let i = 0; i < 1000; i++) value = { arrayValue: { values: [value] } };
    const deep = span('execute_tool', { 'gen_ai.tool.name': 'x' });
    deep.attributes.push({ key: 'gen_ai.tool.call.arguments', value } as never);
    expect(JSON.stringify(send(deep).events)).not.toContain('fond');
  });
});
