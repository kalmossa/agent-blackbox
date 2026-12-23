#!/usr/bin/env node
// Capteur Claude Code : lit un événement de hook sur stdin et l'envoie à la boîte noire.
// Règle d'or de l'étape 1 : ne jamais gêner l'agent. Toute panne est notée, puis on sort en 0.
import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const TIMEOUT_MS = 1500;
const ROOT = new URL('../../', import.meta.url);

const TYPES = {
  SessionStart: 'session_start',
  UserPromptSubmit: 'prompt',
  PreToolUse: 'tool_request',
  PostToolUse: 'tool_result',
  PostToolUseFailure: 'tool_error',
  Notification: 'notification',
  SubagentStop: 'subagent_stop',
  Stop: 'stop',
  SessionEnd: 'session_end',
};

// Déjà portés par l'enveloppe, ou chemins locaux sans intérêt.
const ENVELOPE = new Set([
  'session_id', 'hook_event_name', 'cwd', 'tool_name', 'tool_use_id',
  'transcript_path', 'agent_transcript_path',
]);

export function toEvent(input, id = randomUUID(), now = new Date()) {
  const type = TYPES[input.hook_event_name];
  if (!type || !input.session_id) return null;
  return {
    id,
    sessionId: input.session_id,
    agent: 'claude-code',
    type,
    tool: input.tool_name,
    toolUseId: input.tool_use_id,
    cwd: input.cwd,
    occurredAt: now.toISOString(),
    payload: Object.fromEntries(Object.entries(input).filter(([key]) => !ENVELOPE.has(key))),
  };
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

/** Un trou dans l'enregistrement doit se voir : on note l'événement perdu, sans son contenu. */
function reportLoss(event, reason) {
  try {
    mkdirSync(new URL('.local/', ROOT), { recursive: true });
    const line = { at: new Date().toISOString(), id: event?.id, sessionId: event?.sessionId, type: event?.type, reason };
    appendFileSync(new URL('.local/hook-losses.log', ROOT), `${JSON.stringify(line)}\n`);
  } catch {
    // Rien de plus à faire sans gêner l'agent.
  }
}

async function main() {
  let event = null;
  try {
    event = toEvent(JSON.parse(await readStdin()));
    if (!event) return;
    const envFile = new URL('.env', ROOT);
    if (existsSync(envFile)) process.loadEnvFile(envFile);
    const res = await fetch(`${process.env.BLACKBOX_URL}/v1/events`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': process.env.BLACKBOX_API_KEY ?? '' },
      body: JSON.stringify(event),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) reportLoss(event, `HTTP ${res.status}`);
  } catch (error) {
    reportLoss(event, error.cause?.code ?? error.name);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
