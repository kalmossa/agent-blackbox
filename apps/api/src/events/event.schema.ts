import { z } from 'zod';

export const EVENT_TYPES = [
  'session_start',
  'prompt',
  'message',
  'model_call',
  'tool_request',
  'decision',
  'tool_result',
  'tool_error',
  'tool_denied',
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
  source: z.enum(['live', 'import']).default('live'),
  // Une décision vient du serveur : un capteur ne peut pas en inventer une.
  type: z.enum(EVENT_TYPES).exclude(['decision']),
  tool: z.string().max(200).optional(),
  toolUseId: z.string().max(200).optional(),
  cwd: z.string().max(1000).optional(),
  occurredAt: z.iso.datetime(),
  payload: z.record(z.string(), z.unknown()),
});

export const batchSchema = z.object({ events: z.array(incomingEventSchema).min(1).max(500) });

/** Ce qui est écrit dans le journal : l'événement, le tenant authentifié et les règles déclenchées. */
export const journalEventSchema = incomingEventSchema.extend({
  type: z.enum(EVENT_TYPES),
  tenantId: z.string().min(1),
  risks: z.array(z.string()).default([]),
});

export const findingSchema = z.object({
  tenantId: z.string().min(1),
  id: z.string().min(1).max(200),
  sessionId: z.string().min(1).max(200),
  detector: z.string().min(1).max(100),
  severity: z.enum(['high', 'medium', 'low']),
  title: z.string().max(300),
  detail: z.string().max(4000),
  eventIds: z.array(z.string()).max(50),
  occurredAt: z.iso.datetime({ offset: true }),
});

export type IncomingEvent = z.infer<typeof incomingEventSchema>;
export type JournalEvent = z.infer<typeof journalEventSchema>;
export type FindingMessage = z.infer<typeof findingSchema>;
