#!/usr/bin/env node
// Capteur Claude Code : lit un événement de hook sur stdin et l'envoie à la boîte noire.
// Avant chaque outil, il demande une décision et la transmet à Claude Code.
// Si la boîte noire est en panne, l'agent continue normalement et la perte est notée ;
// avec BLACKBOX_ON_FAILURE=ask, Claude Code demande alors confirmation dans le terminal.
import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const TIMEOUT_MS = 1500;
/** Plus long que l'attente d'une personne côté serveur (APPROVAL_TIMEOUT_MS). L'exécuteur de missions l'allonge. */
const DECISION_TIMEOUT_MS = 65_000;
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

/** Pendant une mission, les commandes passent par un conteneur : pour les règles et les détecteurs, c'est toujours Bash. */
const toolName = (name) => (name === 'mcp__bac__Bash' ? 'Bash' : name);

/** Le dossier du projet, pas le dossier courant : l'agent change souvent de dossier. */
const projectDir = (input) => process.env.CLAUDE_PROJECT_DIR || input.cwd;

export function toEvent(input, id = randomUUID(), now = new Date()) {
  const type = TYPES[input.hook_event_name];
  if (!type || !input.session_id) return null;
  return {
    id,
    sessionId: input.session_id,
    agent: 'claude-code',
    type,
    tool: toolName(input.tool_name),
    toolUseId: input.tool_use_id,
    cwd: projectDir(input),
    occurredAt: now.toISOString(),
    payload: Object.fromEntries(Object.entries(input).filter(([key]) => !ENVELOPE.has(key))),
  };
}

/** Réponse attendue par Claude Code. Rien à dire = rien à écrire : il suit ses propres permissions. */
export function toHookOutput({ decision, reason }) {
  if (decision !== 'allow' && decision !== 'deny' && decision !== 'ask') return '';
  return JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: decision,
      permissionDecisionReason: reason,
    },
  });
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
    const needsDecision = event.type === 'tool_request';
    const res = await fetch(`${process.env.BLACKBOX_URL}/v1/${needsDecision ? 'decisions' : 'events'}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': process.env.BLACKBOX_API_KEY ?? '' },
      body: JSON.stringify(event),
      signal: AbortSignal.timeout(needsDecision ? Number(process.env.BLACKBOX_DECISION_TIMEOUT_MS ?? DECISION_TIMEOUT_MS) : TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (needsDecision) process.stdout.write(toHookOutput(await res.json()));
  } catch (error) {
    reportLoss(event, error.cause?.code ?? error.message);
    if (event?.type === 'tool_request' && process.env.BLACKBOX_ON_FAILURE === 'ask') {
      process.stdout.write(toHookOutput({ decision: 'ask', reason: 'Boîte noire injoignable.' }));
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
