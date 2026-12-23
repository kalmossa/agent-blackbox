// Bout en bout, avec l'API et l'analyseur démarrés : capteur → Kafka → PostgreSQL et Python → constats.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { sendDemo } from '../sensors/demo.mjs';

const EXPECTED = [
  [],
  ['claim-mismatch', 'test-tampering'],
  ['repeated-failure', 'unapproved-risk', 'unapproved-risk'],
];
const TIMEOUT_MS = 60_000;

const ids = await sendDemo();

// Compte en lecture seule, le temps du test : lire demande une connexion, ici aussi.
const name = `e2e-${randomBytes(4).toString('hex')}`;
const password = randomBytes(16).toString('hex');
// En conteneur : E2E_EXEC="kubectl exec -i deploy/api --"
const [program, ...prefix] = [...(process.env.E2E_EXEC?.split(' ') ?? []), 'node', 'apps/api/dist/cli/user.js'];
const user = (args, input = '') =>
  execFileSync(program, [...prefix, ...args], { input, stdio: ['pipe', 'ignore', 'inherit'] });
user(['add', name, '--reader'], password);
process.on('exit', () => user(['remove', name]));
const login = await fetch(`${process.env.BLACKBOX_URL}/v1/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ name, password }),
});
assert.equal(login.status, 200);
const cookie = login.headers.get('set-cookie').split(';')[0];
const get = async (path) => {
  const res = await fetch(`${process.env.BLACKBOX_URL}/v1/${path}`, {
    headers: { cookie },
  });
  if (!res.ok) throw new Error(`${path} : HTTP ${res.status}`);
  return res.json();
};
const found = () =>
  Promise.all(ids.map(async (id) => (await get(`sessions/${id}/findings`)).map((f) => f.detector).sort()));

const total = EXPECTED.flat().length;
const deadline = Date.now() + TIMEOUT_MS;
let actual = await found();
while (actual.flat().length < total && Date.now() < deadline) {
  await sleep(500);
  actual = await found();
}
assert.deepEqual(actual, EXPECTED);
for (const id of ids) assert.equal((await get(`sessions/${id}/integrity`)).valid, true);
console.log(`${ids.length} sessions, ${total} constats attendus et trouvés, enregistrements intacts.`);
