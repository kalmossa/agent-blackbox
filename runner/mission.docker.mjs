// Une mission complète avec un faux agent, un vrai dépôt et de vrais conteneurs. Demande Docker : npm run test:sandbox
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

const home = mkdtempSync(join(tmpdir(), 'mission-'));
process.env.BOITE_NOIRE_HOME = join(home, 'exécuteur');
after(() => rmSync(home, { recursive: true, force: true, maxRetries: 5 }));

const { runMission } = await import('./mission.mjs');
const { MISSIONS, DEFAULT_IMAGE } = await import('./config.mjs');
const { git } = await import('./git.mjs');

const path = join(home, 'projet');
await git(['init', '--quiet', path]);
writeFileSync(join(path, 'etat.txt'), 'rouge');
await git(['-C', path, 'add', '--all']);
await git(['-C', path, '-c', 'user.name=t', '-c', 'user.email=t@exemple.invalid', 'commit', '--quiet', '-m', 'début']);

/** @param {string} check @param {(root: string) => void} work ce que fait l'agent */
const run = (check, work) => {
  const mission = { id: randomUUID(), agent: 'faux', instruction: 'Fais-le' };
  const blackbox = { post: async () => ({}) };
  const project = { name: 'projet', path, check, prepare: '', image: DEFAULT_IMAGE };
  const agents = {
    faux: async () => {
      work(join(MISSIONS, mission.id, 'projet'));
      return 'Fait.';
    },
  };
  return runMission({ mission, previous: [], project, blackbox, signal: new AbortController().signal, env: {}, call: () => {}, agents });
};

test('ne reproche pas à l’agent un contrôle déjà rouge avant lui', async () => {
  const { status, check, files } = await run('grep vert etat.txt', (root) => writeFileSync(join(root, 'autre.txt'), 'x'));
  assert.equal(status, 'REVIEW');
  assert.equal(check.failedBefore, true);
  assert.deepEqual(files.map((f) => f.path), ['autre.txt']);
  assert.ok(!existsSync(join(path, 'autre.txt'))); // le vrai projet n'a pas bougé
});

test('signale un contrôle que l’agent a cassé, et ne laisse pas de copie de comparaison', async () => {
  const { check } = await run('grep rouge etat.txt', (root) => writeFileSync(join(root, 'etat.txt'), 'cassé'));
  assert.deepEqual([check.ok, check.failedBefore], [false, false]);
  assert.equal(readdirSync(MISSIONS).length, 2); // une par mission
});
