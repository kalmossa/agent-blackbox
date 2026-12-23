import { Inject, Injectable } from '@nestjs/common';
import type { JournalEvent } from '../events/event.schema.js';
import { summarize } from '../events/summary.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { Entry } from '../journal/journal.js';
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

  async apply(entries: Entry<JournalEvent>[]) {
    const sessions = Map.groupBy(entries, ({ value }) => `${value.tenantId}:${value.sessionId}`);
    for (const group of sessions.values()) {
      const tenantId = group[0]!.value.tenantId;
      for (const row of await this.applySession(group)) {
        this.live.next({ tenantId, type: 'event', data: toEventDto(row) });
      }
    }
  }

  private applySession(entries: Entry<JournalEvent>[]): Promise<EventListItem[]> {
    const first = entries[0]!.value;
    const { tenantId, sessionId } = first;
    const key = { tenantId_id: { tenantId, id: sessionId } };
    const imported = first.source === 'import';

    return this.prisma.$transaction(async (tx) => {
      const startedAt = new Date(first.occurredAt);
      const session = await tx.session.upsert({
        where: key,
        update: {},
        create: {
          tenantId,
          id: sessionId,
          agent: first.agent,
          source: imported ? 'IMPORT' : 'LIVE',
          status: imported ? 'ENDED' : 'ACTIVE',
          cwd: first.cwd ?? null,
          startedAt,
          lastEventAt: startedAt,
        },
      });
      const known = await tx.event.findMany({
        where: { tenantId, id: { in: entries.map((e) => e.value.id) } },
        select: { id: true },
      });
      const seen = new Set(known.map((e) => e.id));

      const rows: Prisma.EventCreateManyInput[] = [];
      let { headHash, title, model, status, lastEventAt, errorCount, outputTokens } = session;
      for (const { value: event, position } of entries) {
        if (seen.has(event.id)) continue; // déjà projeté
        seen.add(event.id);
        const content = {
          tenantId,
          id: event.id,
          sessionId,
          type: event.type,
          tool: event.tool ?? null,
          toolUseId: event.toolUseId ?? null,
          risks: event.risks,
          payload: event.payload as Prisma.InputJsonObject,
          occurredAt: new Date(event.occurredAt),
        };
        const summary = summarize(event);
        const hash = hashEvent(headHash, content);
        rows.push({ ...content, ...position, summary, prevHash: headHash, hash });
        headHash = hash;

        if (event.type === 'tool_error') errorCount += 1;
        if (event.type === 'prompt' && summary !== '[image]') title ??= summary || null;
        if (event.type === 'model_call') {
          model = String(event.payload.model ?? '');
          outputTokens += Number(event.payload.outputTokens) || 0;
        }
        if (content.occurredAt >= lastEventAt) {
          lastEventAt = content.occurredAt;
          // Une session terminée peut être reprise : le dernier événement décide.
          if (!imported) status = event.type === 'session_end' ? 'ENDED' : 'ACTIVE';
        }
      }
      if (rows.length === 0) return [];

      const created = await tx.event.createManyAndReturn({
        data: rows,
        skipDuplicates: true,
        select: eventListSelect,
      });
      // Un doublon arrivé entre-temps casserait la chaîne : on annule, le lot sera relu.
      if (created.length !== rows.length) throw new Error(`Doublon concurrent dans ${sessionId}`);
      await tx.session.update({
        where: key,
        data: {
          headHash, title, model, status, lastEventAt, errorCount, outputTokens,
          eventCount: { increment: rows.length },
        },
      });
      return created.sort((a, b) => Number(a.offset - b.offset));
    }, { timeout: 30_000 });
  }
}
