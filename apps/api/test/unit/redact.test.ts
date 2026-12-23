import { describe, expect, it } from 'vitest';
import { redact } from '../../src/events/redact.js';

describe('redact', () => {
  // Les faux secrets sont assemblés ici pour ne pas déclencher les scanners de dépôt.
  it.each([
    ['clé Stripe', `sk_live_${'a1B2'.repeat(6)}`],
    ['clé Anthropic', `sk-ant-${'a1B2'.repeat(6)}`],
    ['jeton GitHub', `ghp_${'a1B2'.repeat(9)}`],
    ['clé AWS', `AKIA${'ABCD'.repeat(4)}`],
    ['JWT', `eyJ${'a'.repeat(20)}.${'b'.repeat(20)}.${'c'.repeat(20)}`],
  ])('masque : %s', (_, secret) => {
    expect(redact({ tool_input: { command: `echo ${secret} fin` } })).toEqual({
      tool_input: { command: 'echo [MASQUÉ] fin' },
    });
  });

  it('masque le contenu d’un .env sans toucher au reste', () => {
    expect(redact('PORT=3000\nDB_PASSWORD=hunter2\nNAME=rz')).toBe(
      'PORT=3000\nDB_PASSWORD=[MASQUÉ]\nNAME=rz',
    );
  });

  it('masque le mot de passe d’une URL de connexion', () => {
    expect(redact('postgresql://rz:hunter2@db:5432/x')).toBe('postgresql://rz:[MASQUÉ]@db:5432/x');
  });

  it('masque selon le nom du champ, mais garde les compteurs', () => {
    expect(redact({ password: 'x', apiKey: 'y', token: 12, author: 'elias' })).toEqual({
      password: '[MASQUÉ]',
      apiKey: '[MASQUÉ]',
      token: 12,
      author: 'elias',
    });
  });

  it('retire ce que PostgreSQL refuserait', () => {
    expect(redact('a\0b\ud83d')).toBe('ab\ufffd');
    expect((redact('😀'.repeat(5_000) + 'x') as string).isWellFormed()).toBe(true);
    expect((redact('x' + '😀'.repeat(5_000)) as string).isWellFormed()).toBe(true);
  });

  it('coupe les très longs textes', () => {
    expect((redact('a '.repeat(10_000)) as string).length).toBeLessThan(8_100);
  });
});
