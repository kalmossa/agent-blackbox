import { z } from 'zod';

export const EVENT_TYPES = [
  'session_start',
  'prompt',
  'tool_request',
  'tool_result',
  'tool_error',
  'notification',
  'subagent_stop',
  'stop',
  'session_end',
] as const;

/** Ce qu'un capteur envoie. */
export const incomingEventSchema = z.object({
  id: z.uuid(),
  sessionId: z.string().min(1).max(200),
  agent: z.string().min(1).max(100),
  type: z.enum(EVENT_TYPES),
  tool: z.string().max(200).optional(),
  toolUseId: z.string().max(200).optional(),
  cwd: z.string().max(1000).optional(),
  occurredAt: z.iso.datetime(),
  payload: z.record(z.string(), z.unknown()),
});

/** Ce qui est écrit dans le journal : l'événement, plus le tenant authentifié. */
export const journalEventSchema = incomingEventSchema.extend({ tenantId: z.string().min(1) });

export type IncomingEvent = z.infer<typeof incomingEventSchema>;
export type JournalEvent = z.infer<typeof journalEventSchema>;
