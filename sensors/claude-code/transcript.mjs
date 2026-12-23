// Traduit un transcript Claude Code (~/.claude/projects/**/*.jsonl) en événements de la boîte noire.
// Permet d'analyser des sessions déjà passées, sans avoir branché le capteur avant.
import { createHash } from 'node:crypto';

// Le serveur masque puis coupe à 8 000 caractères : inutile d'envoyer beaucoup plus.
const MAX_STRING = 20_000;

/** Identifiant stable : réimporter le même transcript ne crée aucun doublon. */
function stableId(...parts) {
  const h = createHash('sha256').update(parts.join('\0')).digest('hex');
  const variant = ((parseInt(h[16], 16) & 3) | 8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const cut = (text) => (text.length > MAX_STRING ? text.slice(0, MAX_STRING) : text);

function trim(value) {
  if (typeof value === 'string') return cut(value);
  if (Array.isArray(value)) return value.map(trim);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, trim(v)]));
  }
  return value;
}

const textOf = (content) =>
  typeof content === 'string'
    ? content
    : (content ?? [])
        .map((block) => (block.type === 'text' ? block.text : block.type === 'image' ? '[image]' : ''))
        .filter(Boolean)
        .join('\n');

/** Retire ce que l'outil ajoute autour du texte tapé par la personne. */
function humanText(row) {
  if (row.isMeta || row.isCompactSummary || (row.origin && row.origin.kind !== 'human')) return '';
  const text = textOf(row.message.content)
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '')
    .trim();
  return /^<(command-|local-command|task-notification|bash-)|^\[Request interrupted/.test(text) ? '' : text;
}

const REFUSED = /^(The user doesn't want to (proceed|take this action)|Permission to use|\[Request interrupted)/;

export function* eventsFromRows(rows, sessionId) {
  const tools = new Map();
  const calls = new Set();
  let started = false;
  let root;

  for (const row of rows) {
    if ((row.type !== 'user' && row.type !== 'assistant') || row.isSidechain || !row.message) continue;
    let index = 0;
    root ??= row.cwd;
    const make = (type, payload, extra = {}) => ({
      id: stableId(sessionId, row.uuid, String(index++)),
      sessionId,
      agent: 'claude-code',
      source: 'import',
      type,
      cwd: root,
      occurredAt: new Date(row.timestamp).toISOString(),
      payload: trim(payload),
      ...extra,
    });

    if (!started) {
      started = true;
      yield make('session_start', { source: 'transcript', version: row.version, gitBranch: row.gitBranch });
    }

    const { content } = row.message;
    const blocks = Array.isArray(content) ? content : [];

    if (row.type === 'user') {
      for (const block of blocks.filter((b) => b.type === 'tool_result')) {
        const output = textOf(block.content);
        const extra = { tool: tools.get(block.tool_use_id), toolUseId: block.tool_use_id };
        if (!block.is_error) yield make('tool_result', { tool_response: output }, extra);
        else if (REFUSED.test(output)) yield make('tool_denied', { reason: output }, extra);
        else yield make('tool_error', { error: output }, extra);
      }
      const prompt = humanText(row);
      if (prompt) yield make('prompt', { prompt });
      continue;
    }

    // Un même appel au modèle est réparti sur plusieurs lignes : on ne compte ses jetons qu'une fois.
    const { id, model, usage } = row.message;
    if (id && usage && model !== '<synthetic>' && !calls.has(id)) {
      calls.add(id);
      yield make('model_call', {
        model,
        inputTokens: usage.input_tokens ?? 0,
        cacheReadTokens: usage.cache_read_input_tokens ?? 0,
        cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
        outputTokens: usage.output_tokens ?? 0,
      });
    }
    for (const block of blocks) {
      if (block.type === 'text' && block.text.trim()) {
        // Même forme que le hook Stop : la dernière réponse d'un tour.
        if (row.message.stop_reason === 'end_turn') yield make('stop', { last_assistant_message: block.text });
        else yield make('message', { text: block.text });
      }
      if (block.type === 'tool_use') {
        tools.set(block.id, block.name);
        yield make('tool_request', { tool_input: block.input }, { tool: block.name, toolUseId: block.id });
      }
    }
  }
}
