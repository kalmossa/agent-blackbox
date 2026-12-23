import type { JournalEvent } from './event.schema.js';

const firstLine = (value: unknown) =>
  typeof value === 'string' ? (value.trim().split('\n', 1)[0] ?? '').slice(0, 240).toWellFormed() : '';

/** Une ligne lisible par événement, calculée une fois à l'écriture. */
export function summarize({ type, payload: p }: Pick<JournalEvent, 'type' | 'payload'>): string {
  switch (type) {
    case 'tool_request': {
      const input = (p.tool_input ?? {}) as Record<string, unknown>;
      return firstLine(
        input.command ?? input.file_path ?? input.notebook_path ?? input.pattern ?? input.url ??
          input.query ?? input.description ?? input.prompt ?? input.skill,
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
