import { describe, expect, it } from 'vitest';
import { summarize } from '../../src/events/summary.js';

const tool = (tool_input: object) => summarize({ type: 'tool_request', payload: { tool_input } });

describe('summarize', () => {
  it.each([
    [{ command: 'cd "/c/mon projet" && npm test' }, 'npm test'],
    [{ command: 'cd /srv; ls\npwd' }, 'ls'],
    [{ command: 'cd /srv' }, 'cd /srv'],
    [{ file_path: 'a.ts', content: 'x' }, 'a.ts'],
    [{ action: 'screenshot' }, 'screenshot'],
    [{ depth: 3 }, ''],
    [{ numero: '1043', montant: 120 }, 'numero : 1043, montant : 120'],
    [{ to: 'a@exemple.fr', body: 'Bonjour\nligne 2', options: {} }, 'to : a@exemple.fr, body : Bonjour'],
  ])('outil %j', (input, expected) => expect(tool(input)).toBe(expected));

  it('saute les images collées', () => {
    const prompt = (text: string) => summarize({ type: 'prompt', payload: { prompt: text } });
    expect(prompt('[image]\n\nCorrige ce bug')).toBe('Corrige ce bug');
    expect(prompt('[Image] [Image]Corrige')).toBe('Corrige');
    expect(prompt('[image]')).toBe('[image]');
    expect(prompt('**Fait.** Suite')).toBe('Fait. Suite');
  });
});
