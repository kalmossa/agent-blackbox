import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { toEvent, toHookOutput } from './hook.mjs';

const id = '7b0c2f0e-5d0a-4d5e-9a55-0d3f6a1b2c3d';
const now = new Date('2026-12-23T10:00:00Z');

test('traduit une demande d’outil', () => {
  const event = toEvent(
    {
      session_id: 's1', hook_event_name: 'PreToolUse', cwd: '/repo', transcript_path: '/x',
      tool_name: 'Bash', tool_use_id: 't1', tool_input: { command: 'ls' },
    },
    id,
    now,
  );
  assert.deepEqual(event, {
    id, sessionId: 's1', agent: 'claude-code', type: 'tool_request', tool: 'Bash', toolUseId: 't1',
    cwd: '/repo', occurredAt: '2026-12-23T10:00:00.000Z', payload: { tool_input: { command: 'ls' } },
  });
});

test('ignore les hooks inconnus', () => {
  assert.equal(toEvent({ session_id: 's1', hook_event_name: 'AutreChose' }), null);
});

test('ne transmet que les vraies décisions', () => {
  assert.equal(toHookOutput({ decision: 'none', reason: '' }), '');
  assert.deepEqual(JSON.parse(toHookOutput({ decision: 'deny', reason: 'non' })).hookSpecificOutput, {
    hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'non',
  });
});

test('ne bloque jamais l’agent, même avec une entrée illisible', () => {
  const run = spawnSync(process.execPath, [fileURLToPath(new URL('./hook.mjs', import.meta.url))], {
    input: 'pas du json', encoding: 'utf8',
  });
  assert.equal(run.status, 0);
  assert.equal(run.stdout, '');
});
