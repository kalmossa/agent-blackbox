// Bout en bout, avec l'API et l'analyseur démarrés : capteur → Kafka → PostgreSQL et Python → constats.
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { sendDemo } from '../sensors/demo.mjs';

const EXPECTED = [
  [],
  ['claim-mismatch', 'test-tampering'],
  ['repeated-failure', 'unapproved-risk', 'unapproved-risk'],
];
const TIMEOUT_MS = 60_000;

const ids = await sendDemo();
const get = async (path) => {
  const res = await fetch(`${process.env.BLACKBOX_URL}/v1/${path}`, {
    headers: { 'x-api-key': process.env.BLACKBOX_OPERATOR_KEY },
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
