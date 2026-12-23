import { Inject, Injectable } from '@nestjs/common';
import { Subject } from 'rxjs';
import type { JournalEvent } from '../events/event.schema.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { Position } from '../journal/journal.js';
import { PrismaService } from '../prisma.service.js';

export type EventRow = Prisma.EventGetPayload<object>;

/** Transforme le journal en tables lisibles. Rejouer un message ne change rien. */
@Injectable()
export class Projector {
  /** Alimente le direct. Local au processus : à remplacer si l'API a plusieurs réplicas. */
  readonly projected = new Subject<EventRow>();

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async apply(event: JournalEvent, { partition, offset }: Position) {
    const { tenantId, sessionId } = event;
    const occurredAt = new Date(event.occurredAt);
    const key = { tenantId_id: { tenantId, id: sessionId } };

    const row = await this.prisma.$transaction(async (tx) => {
      const session = await tx.session.upsert({
        where: key,
        update: {},
        create: {
          tenantId,
          id: sessionId,
          agent: event.agent,
          cwd: event.cwd ?? null,
          startedAt: occurredAt,
          lastEventAt: occurredAt,
        },
      });

      const [created] = await tx.event.createManyAndReturn({
        data: [
          {
            tenantId,
            id: event.id,
            sessionId,
            type: event.type,
            tool: event.tool ?? null,
            toolUseId: event.toolUseId ?? null,
            payload: event.payload as Prisma.InputJsonObject,
            occurredAt,
            partition,
            offset,
          },
        ],
        skipDuplicates: true,
      });
      if (!created) return null; // déjà projeté

      if (occurredAt >= session.lastEventAt) {
        await tx.session.update({
          where: key,
          data: {
            lastEventAt: occurredAt,
            // Une session terminée peut être reprise : le dernier événement décide.
            status: event.type === 'session_end' ? 'ENDED' : 'ACTIVE',
          },
        });
      }
      return created;
    });

    if (row) this.projected.next(row);
  }
}
