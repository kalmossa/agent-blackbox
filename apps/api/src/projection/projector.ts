import { Inject, Injectable } from '@nestjs/common';
import type { JournalEvent } from '../events/event.schema.js';
import { summarize } from '../events/summary.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { Position } from '../journal/journal.js';
import { PrismaService } from '../prisma.service.js';
import { Live } from '../stream/live.js';
import { hashEvent } from './chain.js';
import { type EventListItem, eventListSelect, toEventDto } from './event.dto.js';

/** Transforme le journal en tables lisibles. Rejouer un message ne change rien. */
@Injectable()
export class Projector {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(Live) private readonly live: Live,
  ) {}

  async apply(event: JournalEvent, { partition, offset }: Position) {
    const { tenantId, sessionId, payload } = event;
    const occurredAt = new Date(event.occurredAt);
    const key = { tenantId_id: { tenantId, id: sessionId } };
    const imported = event.source === 'import';

    const row = await this.prisma.$transaction(async (tx): Promise<EventListItem | null> => {
      const session = await tx.session.upsert({
        where: key,
        update: {},
        create: {
          tenantId,
          id: sessionId,
          agent: event.agent,
          source: imported ? 'IMPORT' : 'LIVE',
          status: imported ? 'ENDED' : 'ACTIVE',
          cwd: event.cwd ?? null,
          startedAt: occurredAt,
          lastEventAt: occurredAt,
        },
      });

      const content = {
        tenantId,
        id: event.id,
        sessionId,
        type: event.type,
        tool: event.tool ?? null,
        toolUseId: event.toolUseId ?? null,
        risks: event.risks,
        payload: payload as Prisma.InputJsonObject,
        occurredAt,
      };
      const hash = hashEvent(session.headHash, content);
      const [created] = await tx.event.createManyAndReturn({
        data: [
          { ...content, summary: summarize(event), partition, offset, prevHash: session.headHash, hash },
        ],
        skipDuplicates: true,
        select: eventListSelect,
      });
      if (!created) return null; // déjà projeté

      const isLatest = occurredAt >= session.lastEventAt;
      await tx.session.update({
        where: key,
        data: {
          headHash: hash,
          eventCount: { increment: 1 },
          ...(event.type === 'tool_error' && { errorCount: { increment: 1 } }),
          ...(event.type === 'prompt' && !session.title && { title: created.summary }),
          ...(event.type === 'model_call' && {
            model: String(payload.model ?? ''),
            outputTokens: { increment: Number(payload.outputTokens) || 0 },
          }),
          ...(isLatest && { lastEventAt: occurredAt }),
          // Une session terminée peut être reprise : le dernier événement décide.
          ...(isLatest && !imported && { status: event.type === 'session_end' ? 'ENDED' : 'ACTIVE' }),
        },
      });
      return created;
    });

    if (row) this.live.next({ tenantId, type: 'event', data: toEventDto(row) });
  }
}
