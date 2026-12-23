import type { Prisma } from '../generated/prisma/client.js';

/** Sans le contenu : une session peut compter des milliers d'événements. */
export const eventListSelect = {
  id: true,
  sessionId: true,
  type: true,
  tool: true,
  toolUseId: true,
  summary: true,
  risks: true,
  occurredAt: true,
  offset: true,
} satisfies Prisma.EventSelect;

export type EventListItem = Prisma.EventGetPayload<{ select: typeof eventListSelect }>;

// Un BigInt ne passe pas en JSON.
export const toEventDto = (event: EventListItem) => ({ ...event, offset: event.offset.toString() });
