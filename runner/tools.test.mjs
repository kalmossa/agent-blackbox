import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { dockerArgs, shorten } from './sandbox.mjs';
import { inside, useTool } from './tools.mjs';

const base = mkdtempSync(join(tmpdir(), 'outils-'));
const root = join(base, 'projet');
mkdirSync(join(root, 'src'), { recursive: true });
writeFileSync(join(root, 'src', 'a.js'), 'const prix = 1;\nconst prixTotal = 2;\n');
writeFileSync(join(base, 'secret.txt'), 'secret');
after(() => rmSync(base, { recursive: true, force: true }));
const use = (name, input) => useTool(name, input, { root, sandbox: { run: async (c) => ({ ok: c !== 'false', output: `sortie de ${c}` }) } });

test('lit, cherche et liste dans le projet', async () => {
  assert.match(await use('Read', { file_path: '/projet/src/a.js' }), /prixTotal/);
  assert.equal(await use('Grep', { pattern: 'PRIXTOTAL' }), 'src/a.js:2: const prixTotal = 2;');
  assert.equal(await use('Glob', {}), 'src/a.js');
});

test('modifie un passage présent une seule fois', async () => {
  await assert.rejects(use('Edit', { file_path: 'src/a.js', old_string: 'const prix', new_string: 'x' }), /présent 2 fois/);
  await use('Edit', { file_path: 'src/a.js', old_string: 'prix = 1', new_string: 'prix = "$&"' });
  assert.match(readFileSync(join(root, 'src', 'a.js'), 'utf8'), /prix = "\$&"/);
});

test('refuse de sortir du projet', async () => {
  for (const path of ['../secret.txt', join(base, 'secret.txt'), '/projet/../secret.txt', 'C:/Windows/win.ini', '/etc/passwd']) {
    await assert.rejects(use('Read', { file_path: path }), /hors du projet|n’existe pas/, path);
  }
  await assert.rejects(use('Write', { file_path: '../neuf.txt', content: '' }), /hors du projet/);
});

test('ne suit pas un lien qui mène ailleurs', () => {
  symlinkSync(base, join(root, 'lien'), 'junction');
  assert.throws(() => inside(root, 'lien/secret.txt'), /hors du projet/);
  assert.throws(() => inside(root, 'lien/neuf.txt'), /hors du projet/);
});

test('une commande qui échoue rend sa sortie comme une erreur', async () => {
  assert.equal(await use('Bash', { command: 'ls' }), 'sortie de ls');
  await assert.rejects(use('Bash', { command: 'false' }), /sortie de false/);
});

test('le conteneur n’a ni réseau, ni droits, ni autre dossier', () => {
  const args = dockerArgs({ name: 'n', root: '/copie', image: 'node', network: false }, 'ls').join(' ');
  assert.match(args, /--network none/);
  assert.match(args, /--cap-drop ALL/);
  assert.deepEqual(args.match(/--volume \S+/g), ['--volume /copie:/projet']);
});

test('une longue sortie garde son début et sa fin', () => {
  const text = shorten(`debut${'x'.repeat(100)}fin`, 20);
  assert.match(text, /^debut[\s\S]*caractères coupés[\s\S]*fin$/);
});
