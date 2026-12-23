import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eventsFromRows } from './transcript.mjs';

const at = '2026-12-01T10:00:00.000Z';
const user = (uuid, content, extra = {}) => ({ type: 'user', uuid, timestamp: at, cwd: '/repo', message: { content }, ...extra });
const assistant = (uuid, id, block) => ({
  type: 'assistant', uuid, timestamp: at, cwd: '/repo',
  message: { id, model: 'claude-x', usage: { input_tokens: 3, output_tokens: 7 }, content: [block] },
});

const rows = [
  { type: 'mode', mode: 'default' },
  user('u1', 'Corrige le bug<system-reminder>interne</system-reminder>'),
  assistant('a1', 'm1', { type: 'text', text: 'Je regarde.' }),
  assistant('a2', 'm1', { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm test' } }),
  user('u2', [{ type: 'tool_result', tool_use_id: 't1', is_error: true, content: 'Exit code 1' }]),
  assistant('a3', 'm2', { type: 'tool_use', id: 't2', name: 'Edit', input: { file_path: 'a.ts' } }),
  user('u3', [{ type: 'tool_result', tool_use_id: 't2', is_error: true, content: "The user doesn't want to proceed with this tool use." }]),
  { ...assistant('a4', 'm3', { type: 'text', text: 'Fini.' }), message: { id: 'm3', model: 'claude-x', usage: {}, stop_reason: 'end_turn', content: [{ type: 'text', text: 'Fini.' }] } },
  user('u4', '<task-notification>fini</task-notification>'),
  user('u5', 'message automatique', { origin: { kind: 'task' } }),
  user('u6', 'sous-agent', { isSidechain: true }),
];

test('garde les vrais échanges, dans l’ordre', () => {
  const events = [...eventsFromRows(rows, 's1')];
  assert.deepEqual(events.map((e) => e.type), [
    'session_start', 'prompt', 'model_call', 'message', 'tool_request', 'tool_error',
    'model_call', 'tool_request', 'tool_denied', 'model_call', 'stop',
  ]);
  assert.equal(events[1].payload.prompt, 'Corrige le bug');
  assert.equal(events[5].tool, 'Bash');
});

test('un identifiant est stable, et unique', () => {
  const ids = () => [...eventsFromRows(rows, 's1')].map((e) => e.id);
  assert.deepEqual(ids(), ids());
  assert.equal(new Set(ids()).size, ids().length);
  assert.notEqual(ids()[0], [...eventsFromRows(rows, 's2')][0].id);
});
