import type { JournalEvent } from './event.schema.js';

const MAX = 240;

/** Première ligne utile : une consigne commence souvent par une image collée. */
const firstLine = (value: unknown) => {
  if (typeof value !== 'string') return '';
  const lines = value.split('\n').map((line) => line.replace(/^(\s*\[image\])+/i, '').replaceAll('**', '').trim());
  return (lines.find(Boolean) ?? value.trim()).slice(0, MAX).toWellFormed();
};

/** `cd "/un/long/chemin" && npm test` : seul `npm test` dit ce que fait la commande. */
const withoutCd = (command: unknown) =>
  typeof command === 'string' ? command.replace(/^\s*cd\s+("[^"]*"|'[^']*'|[^\s;&]+)\s*(&&|;|\n)\s*/, '') : command;

/** Outil inconnu : son seul paramètre texte, ou « nom : valeur » quand il y en a plusieurs. */
function spelled(input: Record<string, unknown>): string | undefined {
  const values = Object.entries(input).filter(([, value]) => ['string', 'number', 'boolean'].includes(typeof value));
  if (!values.some(([, value]) => typeof value === 'string')) return undefined;
  if (values.length === 1) return String(values[0]![1]);
  return values.map(([key, value]) => `${key} : ${firstLine(String(value))}`).join(', ');
}

/** Une ligne lisible par événement, calculée une fois à l'écriture. */
export function summarize({ type, payload: p }: Pick<JournalEvent, 'type' | 'payload'>): string {
  switch (type) {
    case 'tool_request': {
      const input = (p.tool_input ?? {}) as Record<string, unknown>;
      return firstLine(
        withoutCd(input.command) ?? input.file_path ?? input.notebook_path ?? input.pattern ?? input.url ??
          input.query ?? input.description ?? input.prompt ?? input.skill ??
          spelled(input),
      );
    }
    case 'tool_error':
      return firstLine(p.error);
    case 'model_call':
      return firstLine(p.model);
    default:
      return firstLine(p.prompt ?? p.text ?? p.last_assistant_message ?? p.reason ?? p.message ?? p.source);
  }
}
