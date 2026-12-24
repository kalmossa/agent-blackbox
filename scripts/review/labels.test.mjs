import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describe } from './labels.mjs';

const title = (tool, input) => describe({ tool, input }).title;

test('dit une commande sans le dossier de départ ni le script collé', () => {
  assert.equal(title('Bash', { command: 'cd "C:/un dossier" && npm test' }), 'npm test');
  assert.equal(title('Bash', { command: 'cd "C:/p" && cat > "C:/tmp/volet.py" <<\'EOF\'\nprint(1)\nEOF' }), 'écrit volet.py');
  assert.equal(title('Bash', { command: "py - <<'EOF'\nprint(1)\nEOF" }), 'py - (script)');
});

test('garde la description, et montre alors la commande dessous', () => {
  const step = describe({ tool: 'Bash', input: { command: 'cd /p && npm test', description: 'Lance les tests' }, output: 'x\n12 passed\n', status: 'completed' });
  assert.deepEqual(step, { kind: 'Commande', title: 'Lance les tests', hint: 'npm test', result: '12 passed' });
});

test('traduit les actions du navigateur', () => {
  assert.equal(title('mcp__Claude_Browser__computer', { action: 'screenshot' }), 'Capture de l’écran');
  const actions = [{ name: 'resize_window', input: { preset: 'mobile' } }, { name: 'computer', input: { action: 'screenshot' } }, { name: 'computer', input: { action: 'screenshot' } }];
  assert.equal(title('mcp__Claude_Browser__browser_batch', { actions }), 'Taille téléphone, capture de l’écran');
});

test('préfère le bilan des tests à la dernière ligne', () => {
  const output = '12 passed in 3 s\n[main 1a2b3c] correction';
  assert.equal(describe({ tool: 'Bash', input: { command: 'npm test && git commit' }, output, status: 'completed' }).result, '12 passed in 3 s');
});

test('montre l’erreur d’un échec, et rien pour une simple lecture', () => {
  assert.equal(describe({ tool: 'Edit', input: { file_path: 'a/b.js' }, output: 'Fichier introuvable\ndétail', status: 'failed' }).result, 'Fichier introuvable');
  assert.equal(describe({ tool: 'Read', input: { file_path: 'a/b.js' }, output: 'une ligne', status: 'completed' }).result, '');
});

test('supporte une entrée inattendue', () => {
  assert.equal(describe({ tool: 'mcp__x__browser_batch', input: {} }).title, 'Suite d’actions');
  assert.equal(describe({ tool: 'AskUserQuestion', input: { questions: 'non' } }).title, 'Question');
});
