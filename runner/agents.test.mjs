import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { steady } from './agents.mjs';
import { cleanEnv, runClaude } from './claude.mjs';
import { firstMessage, runLocal, trim } from './local.mjs';

const root = mkdtempSync(join(tmpdir(), 'agent-'));
after(() => rmSync(root, { recursive: true, force: true }));

/** Un faux modèle : il rend les réponses prévues, l'une après l'autre. */
function scripted(...replies) {
  const seen = [];
  const call = async ({ messages }) => {
    seen.push(structuredClone(messages));
    const content = replies.shift();
    return { content, stop_reason: content.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn', usage: { input_tokens: 10, output_tokens: 5 } };
  };
  return { call, seen };
}
const use = (name, input) => ({ type: 'tool_use', id: `${name}-${Math.random()}`, name, input });
const say = (text) => ({ type: 'text', text });

function recorder(decide = () => ({ decision: 'none', reason: '' })) {
  const events = [];
  return { events, add: async (type, payload, extra) => void events.push({ type, payload, ...extra }), decide: async (tool, _, input) => decide(tool, input) };
}
const sandbox = { run: async () => ({ ok: true, output: 'ok' }) };
const run = (options) => runLocal({ instruction: 'Fais-le', root, sandbox, check: '', model: 'faux', contextLimit: 10_000, ...options });

test('l’agent local travaille, et tout est enregistré', async () => {
  const { call } = scripted([say('J’écris.'), use('Write', { file_path: 'a.txt', content: 'a' })], [say('Fini.')]);
  const rec = recorder();
  assert.equal(await run({ call, recorder: rec }), 'Fini.');
  assert.equal(readFileSync(join(root, 'a.txt'), 'utf8'), 'a');
  assert.deepEqual(rec.events.map((e) => e.type), ['session_start', 'prompt', 'model_call', 'message', 'tool_result', 'model_call', 'stop']);
});

test('une action refusée n’est pas faite, et l’agent sait pourquoi', async () => {
  const { call, seen } = scripted([use('Write', { file_path: 'b.txt', content: 'b' })], [say('Je m’arrête.')]);
  const rec = recorder(() => ({ decision: 'deny', reason: 'Refusé par elias.' }));
  await run({ call, recorder: rec });
  assert.throws(() => readFileSync(join(root, 'b.txt')));
  assert.match(seen[1].at(-1).content[0].content, /Refusé par elias/);
  assert.equal(rec.events.some((e) => e.type === 'tool_result'), false);
});

test('sans réponse d’une personne, l’action n’est pas faite', async () => {
  const { call } = scripted([use('Bash', { command: 'rm -rf x' })], [say('Bon.')]);
  let ran = false;
  await run({ call, recorder: recorder(() => ({ decision: 'ask', reason: '' })), sandbox: { run: async () => (ran = true) } });
  assert.equal(ran, false);
});

test('boîte noire injoignable : l’agent s’arrête avant d’agir', async () => {
  const { call } = scripted([use('Write', { file_path: 'c.txt', content: 'c' })]);
  const rec = recorder(() => { throw new Error('injoignable'); });
  await assert.rejects(run({ call, recorder: rec }), /injoignable/);
  assert.throws(() => readFileSync(join(root, 'c.txt')));
});

test('un oubli de contrôle est rappelé une fois', async () => {
  const { call, seen } = scripted(
    [use('Write', { file_path: 'd.txt', content: 'd' })], [say('Fini.')], [use('Bash', { command: 'npm test' })], [say('Vérifié.')],
  );
  assert.equal(await run({ call, recorder: recorder(), check: 'npm test' }), 'Vérifié.');
  assert.match(seen[2].at(-1).content, /sans relancer « npm test »/);
});

test('une reprise rappelle les demandes précédentes', () => {
  assert.match(firstMessage('Corrige', [{ instruction: 'Ajoute X', answer: 'Fait' }]), /Ajoute X[\s\S]*Fait[\s\S]*Corrige/);
});

test('quand la place manque, seuls les anciens résultats partent', () => {
  const messages = [{ role: 'user', content: 'demande' }];
  for (let i = 0; i < 5; i++) {
    messages.push({ role: 'assistant', content: [{ type: 'thinking', thinking: '…' }, use('Read', {})] });
    messages.push({ role: 'user', content: [{ type: 'tool_result', content: `r${i}` }] });
  }
  trim(messages);
  assert.equal(messages[0].content, 'demande');
  assert.deepEqual(messages.filter((m) => m.role === 'user').slice(1).map((m) => /retiré/.test(m.content[0].content)), [true, true, false, false, false]);
});

test('Claude Code : ses commandes passent par le conteneur, et aucune clé ne lui est donnée', async () => {
  const commands = [];
  const env = { ...cleanEnv({ ...process.env, ANTHROPIC_API_KEY: 'x', BLACKBOX_RUNNER_KEY: 'x', POSTGRES_PASSWORD: 'x' }) };
  assert.equal(['ANTHROPIC_API_KEY', 'BLACKBOX_RUNNER_KEY', 'POSTGRES_PASSWORD'].some((name) => name in env), false);
  const answer = JSON.parse(await runClaude({
    id: '00000000-0000-4000-8000-000000000000', instruction: 'Fais-le', check: 'npm test', folder: root, root, env,
    sandbox: { run: async (command) => (commands.push(command), { ok: true, output: 'tests ok' }) },
    command: [process.execPath, fileURLToPath(new URL('./fake-claude.mjs', import.meta.url))],
  }));
  assert.deepEqual(commands, ['npm test']);
  assert.equal(answer.tools.join(), 'Bash');
  assert.equal(answer.result, 'tests ok');
  assert.equal(answer.prompt, 'Fais-le');
  assert.ok(answer.hooks.includes('PreToolUse'));
  assert.equal(answer.args.includes('Bash,'), false);
});

test('Claude Code : une panne est expliquée', async () => {
  const file = join(root, 'panne.mjs');
  writeFileSync(file, 'console.log(JSON.stringify({ is_error: true, result: "Not logged in" }))');
  await assert.rejects(runClaude({ id: 'x', instruction: '', folder: root, root, sandbox, command: [process.execPath, file] }), /Not logged in/);
});

test('un agent n’est déclaré indisponible qu’après deux échecs de suite', () => {
  const up = { id: 'a', ready: true, reason: '' };
  const down = { id: 'a', ready: false, reason: 'panne' };
  const first = steady([], [up]);
  const second = steady(first, [down]);
  assert.equal(second[0].ready, true);
  assert.equal(steady(second, [down])[0].reason, 'panne');
  assert.equal(steady(second, [up])[0].failures, 0);
  assert.equal(steady([], [down])[0].ready, false); // au démarrage, on le dit tout de suite
});
