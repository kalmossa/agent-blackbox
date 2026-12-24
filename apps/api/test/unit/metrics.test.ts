import { expect, test } from 'vitest';
import { metrics, oldestWait } from '../../src/metrics.js';

test('la plus vieille question sans réponse compte, jusqu’à sa réponse', async () => {
  expect(oldestWait()).toBe(0);
  let answer!: (value: string) => void;
  const first = metrics.approvalWait(() => new Promise<string>((resolve) => (answer = resolve)));
  await metrics.approvalWait(async () => 'répondu tout de suite');
  expect(oldestWait(Date.now() + 42_000)).toBe(42);
  answer('oui');
  expect(await first).toBe('oui');
  expect(oldestWait(Date.now() + 42_000)).toBe(0);
});

test('une erreur ne laisse pas une question ouverte', async () => {
  await expect(metrics.approvalWait(() => Promise.reject(new Error('base coupée')))).rejects.toThrow('base coupée');
  expect(oldestWait(Date.now() + 42_000)).toBe(0);
});
