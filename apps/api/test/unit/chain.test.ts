import { describe, expect, it } from 'vitest';
import { canonical, hashEvent, verifyChain } from '../../src/projection/chain.js';

function chain(count: number) {
  let prevHash = '';
  const events = Array.from({ length: count }, (_, i) => {
    const event = {
      tenantId: 't', id: `e${i}`, sessionId: 's', type: 'prompt', tool: null, toolUseId: null, risks: [],
      payload: { b: i, a: { y: 1, x: [1, { d: 1, c: 2 }] } } as Record<string, unknown>,
      occurredAt: new Date(1_700_000_000_000 + i),
    };
    const linked = { ...event, prevHash, hash: hashEvent(prevHash, event) };
    prevHash = linked.hash;
    return linked;
  });
  return { events, head: prevHash };
}

describe('chaîne d’intégrité', () => {
  it('ne dépend pas de l’ordre des clés', () => {
    expect(canonical({ b: 1, a: { d: 1, c: 2 } })).toBe(canonical({ a: { c: 2, d: 1 }, b: 1 }));
  });

  it('valide une chaîne intacte, même vide', () => {
    const { events, head } = chain(5);
    expect(verifyChain(events, head)).toEqual({ valid: true, checked: 5, brokenAt: null });
    expect(verifyChain([], '').valid).toBe(true);
  });

  it('désigne l’événement modifié', () => {
    const { events, head } = chain(5);
    events[2]!.payload.b = 'autre chose';
    expect(verifyChain(events, head)).toEqual({ valid: false, checked: 2, brokenAt: 'e2' });
  });

  it('voit une suppression, au milieu comme à la fin', () => {
    const { events, head } = chain(5);
    expect(verifyChain(events.toSpliced(2, 1), head).valid).toBe(false);
    expect(verifyChain(events.slice(0, 4), head).valid).toBe(false);
  });
});
