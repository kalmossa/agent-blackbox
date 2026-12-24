import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, beforeEach, test } from 'node:test';

const home = mkdtempSync(join(tmpdir(), 'boite-noire-'));
process.env.BOITE_NOIRE_HOME = home;
const { git } = await import('./git.mjs');
const { Workspace } = await import('./workspace.mjs');
after(() => rmSync(home, { recursive: true, force: true, maxRetries: 5 }));

let project;
let real;
beforeEach(async () => {
  const path = mkdtempSync(join(home, 'projet-'));
  real = (...args) => git(['-C', path, '-c', 'user.name=t', '-c', 'user.email=t@t.invalid', '-c', 'commit.gpgsign=false', ...args]);
  await real('init', '--quiet', '--initial-branch=main');
  writeFileSync(join(path, 'a.txt'), 'un\n');
  writeFileSync(join(path, '.gitignore'), '.env\n');
  writeFileSync(join(path, '.env'), 'SECRET=1\n');
  await real('add', '--all');
  await real('commit', '--quiet', '-m', 'départ');
  project = { name: 'essai', path };
});

const start = async () => {
  const id = randomUUID();
  const work = await Workspace.create(id, project);
  return { id, work };
};

test('la copie n’a ni secret, ni dépôt, et le vrai dossier ne bouge pas', async () => {
  const { work } = await start();
  assert.equal(existsSync(join(work.root, '.env')), false);
  assert.equal(existsSync(join(work.root, '.git')), false);
  writeFileSync(join(work.root, 'a.txt'), 'deux\n');
  writeFileSync(join(work.root, 'é.txt'), 'neuf\n');
  const { files, diff } = await work.collect('Change a');
  assert.deepEqual(files, [{ path: 'a.txt', added: 1, removed: 1 }, { path: 'é.txt', added: 1, removed: 0 }]);
  assert.match(diff, /-un\n\+deux/);
  assert.equal(readFileSync(join(project.path, 'a.txt'), 'utf8'), 'un\n');
});

test('garder ajoute le travail au projet, avec un auteur reconnaissable', async () => {
  const { work } = await start();
  writeFileSync(join(work.root, 'a.txt'), 'deux\n');
  await work.collect('Change a');
  assert.match(await work.keep(project), /Ajouté au projet, sur la branche main/);
  assert.equal(readFileSync(join(project.path, 'a.txt'), 'utf8'), 'deux\n');
  assert.match(await real('log', '-1', '--format=%an %s'), /Agent \(boîte noire\) agent: Change a/);
});

test('des modifications en cours ne sont jamais écrasées', async () => {
  const { work } = await start();
  writeFileSync(join(work.root, 'a.txt'), 'deux\n');
  await work.collect('Change a');
  writeFileSync(join(project.path, 'a.txt'), 'à moi\n');
  assert.match(await work.keep(project), /modifications en cours.*git merge agent\//);
  assert.equal(readFileSync(join(project.path, 'a.txt'), 'utf8'), 'à moi\n');
  assert.match(await real('show', `${work.info.branch}:a.txt`), /deux/);
});

test('si le projet a avancé, le travail attend dans sa branche', async () => {
  const { work } = await start();
  writeFileSync(join(work.root, 'a.txt'), 'deux\n');
  await work.collect('Change a');
  await real('commit', '--quiet', '--allow-empty', '-m', 'suite');
  assert.match(await work.keep(project), /a avancé entre-temps/);
  assert.equal(readFileSync(join(project.path, 'a.txt'), 'utf8'), 'un\n');
});

test('un .git glissé par l’agent est ignoré', async () => {
  const { work } = await start();
  writeFileSync(join(work.root, '.git'), 'gitdir: /ailleurs\n');
  writeFileSync(join(work.root, 'a.txt'), 'deux\n');
  assert.equal((await work.collect('Piège')).files.length, 1);
});

test('une reprise continue la même copie, et le diff part toujours du début', async () => {
  const { id, work } = await start();
  writeFileSync(join(work.root, 'a.txt'), 'deux\n');
  await work.collect('Premier tour');
  const next = await Workspace.takeOver(randomUUID(), id);
  writeFileSync(join(next.root, 'b.txt'), 'b\n');
  assert.deepEqual((await next.collect('Second tour')).files.map((f) => f.path), ['a.txt', 'b.txt']);
  assert.equal(existsSync(Workspace.folder(id)), false);
});

test('un identifiant ne peut pas désigner un autre dossier', () => {
  assert.throws(() => Workspace.folder('../../ailleurs'));
});
