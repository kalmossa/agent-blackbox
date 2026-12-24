// Vérifie le conteneur pour de vrai. Demande Docker : npm run test:sandbox
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { DEFAULT_IMAGE } from './config.mjs';
import { Sandbox } from './sandbox.mjs';

const root = mkdtempSync(join(tmpdir(), 'bac-'));
writeFileSync(join(root, 'a.txt'), 'bonjour');
after(() => rmSync(root, { recursive: true, force: true }));
const sandbox = new Sandbox({ root, image: DEFAULT_IMAGE });

test('lit et écrit dans la copie', { concurrency: true }, async () => {
  assert.deepEqual(await sandbox.run('cat a.txt && echo x > b.txt'), { ok: true, output: 'bonjour' });
  assert.ok(existsSync(join(root, 'b.txt')));
});
test('n’a pas Internet', async () => {
  const { ok } = await sandbox.run('node -e "fetch(\'https://example.com\').then(() => process.exit(0), () => process.exit(7))"');
  assert.equal(ok, false);
});
test('ne tourne pas en administrateur', async () => {
  assert.notEqual((await sandbox.run('id -u')).output, '0');
  assert.equal((await sandbox.run('echo x > /etc/x')).ok, false);
});
test('une commande sans fin est coupée', async () => {
  assert.match((await sandbox.run('sleep 60', { timeout: 3_000 })).output, /Arrêtée après 3 s/);
});
test('un arrêt demandé coupe la commande', async () => {
  const stop = new AbortController();
  setTimeout(() => stop.abort('stop'), 1_500);
  await assert.rejects(new Sandbox({ root, image: DEFAULT_IMAGE, signal: stop.signal }).run('sleep 60'), (reason) => reason === 'stop');
});
