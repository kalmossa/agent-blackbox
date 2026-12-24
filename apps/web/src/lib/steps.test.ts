import { describe, expect, it } from 'vitest';
import type { AgentEvent } from './api';
import { diff } from './diff';
import { rich } from './rich';
import { indexByEvent, toSteps } from './steps';

let n = 0;
const event = (type: string, extra: Partial<AgentEvent> = {}): AgentEvent => ({
  id: `e${n++}`, sessionId: 's', type, tool: null, toolUseId: null, summary: '', risks: [], offset: '0',
  occurredAt: new Date(n * 1000).toISOString(), ...extra,
});
const bash = (type: string, extra: Partial<AgentEvent> = {}) =>
  event(type, { tool: 'Bash', toolUseId: 't1', ...extra });

describe('toSteps', () => {
  it('réunit la demande, la décision et le résultat', () => {
    const events = [
      event('prompt'),
      bash('tool_request', { summary: 'rm -rf x' }),
      bash('decision', { summary: 'Autorisé dans la boîte noire.' }),
      event('model_call'),
      bash('tool_error'),
    ];
    const steps = toSteps(events);
    expect(steps).toHaveLength(2);
    expect(steps[1]).toMatchObject({ state: 'error', lane: 1, durationMs: 3000, resultId: events[4]!.id });
    expect(indexByEvent(steps).get(events[2]!.id)).toBe(1);
  });

  it('montre un refus, qui n’a jamais de résultat', () => {
    const steps = toSteps([bash('tool_request'), bash('decision', { summary: 'Refusé par une personne.' })]);
    expect(steps[0]).toMatchObject({ state: 'denied', resultId: null });
  });

  it('garde un résultat dont la demande manque', () => {
    expect(toSteps([bash('tool_error')])).toMatchObject([{ state: 'error', label: 'Commande' }]);
  });
});

describe('rich', () => {
  it('sépare le gras, le code et les blocs, sans interpréter le HTML', () => {
    expect(rich('**Fait** : `a.ts` <b>\n\n```sh\nls\n```')).toEqual([
      { kind: 'text', parts: [
        { kind: 'bold', text: 'Fait' }, { kind: 'text', text: ' : ' },
        { kind: 'code', text: 'a.ts' }, { kind: 'text', text: ' <b>' },
      ] },
      { kind: 'code', text: 'ls' },
    ]);
  });
});

describe('diff', () => {
  it('ne montre que ce qui change, avec un peu de contexte', () => {
    expect(diff('1\n2\n3\n4\na\nz', '1\n2\n3\n4\nb\nc\nz').map((l) => l.kind + l.text)).toEqual([
      ' 2', ' 3', ' 4', '-a', '+b', '+c', ' z',
    ]);
  });
  it('supporte un ajout pur et un texte identique', () => {
    expect(diff('a', 'a\nb').map((l) => l.kind + l.text)).toEqual([' a', '+b']);
    expect(diff('a', 'a').map((l) => l.kind + l.text)).toEqual([' a']);
  });
});
