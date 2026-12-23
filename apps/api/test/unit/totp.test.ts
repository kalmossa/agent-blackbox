import { expect, it } from 'vitest';
import { base32, codeFor, matchingStep, newSecret, open, seal, stepAt } from '../../src/auth/totp.js';

const RFC_SECRET = Buffer.from('12345678901234567890');

// Valeurs officielles, annexe B de la RFC 6238 (6 derniers chiffres).
it.each([
  [59, '287082'],
  [1111111109, '081804'],
  [1234567890, '005924'],
  [20000000000, '353130'],
])('donne le code officiel à %i s', (seconds, code) => {
  expect(codeFor(RFC_SECRET, stepAt(seconds * 1000))).toBe(code);
});

it('encode le secret pour les applications', () => {
  expect(base32(RFC_SECRET)).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
});

it('tolère 30 s de décalage, pas plus', () => {
  const now = 1_800_000_000_000;
  const at = (offset: number) => matchingStep(RFC_SECRET, codeFor(RFC_SECRET, stepAt(now) + offset), now);
  expect([-1, 0, 1].every((o) => at(o) !== undefined)).toBe(true);
  expect(at(-2)).toBeUndefined();
  expect(at(2)).toBeUndefined();
});

it('ne déchiffre pas avec une autre clé', () => {
  const secret = newSecret();
  const sealed = seal(secret, 'clé');
  expect(open(sealed, 'clé')).toEqual(secret);
  expect(() => open(sealed, 'autre')).toThrow();
});
