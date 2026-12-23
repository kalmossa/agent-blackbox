import { randomUUID } from 'node:crypto';
import type { Journal } from '../journal/journal.js';
import type { PrismaService } from '../prisma.service.js';
import type { Projector } from './projector.js';

/** Efface la projection PostgreSQL et la reconstruit depuis le premier message Kafka. */
export async function rebuildProjection(
  prisma: PrismaService,
  journal: Journal,
  projector: Projector,
): Promise<number> {
  const bounds = (await journal.endOffsets()).filter((b) => b.high > b.low);
  const available = bounds.reduce((n, b) => n + (b.high - b.low), 0n);
  const stored = await prisma.event.count();
  if (available < BigInt(stored)) {
    throw new Error(
      `Refusé : le journal contient ${available} messages pour ${stored} événements en base. Effacer ferait perdre des données.`,
    );
  }
  await prisma.$transaction([prisma.event.deleteMany(), prisma.session.deleteMany()]);
  if (bounds.length === 0) return 0;

  const remaining = new Map(bounds.map((b) => [b.partition, b.high - 1n]));
  await new Promise<void>((resolve, reject) => {
    journal
      .consumeEvents((event, position) => projector.apply(event, position), {
        groupId: `rebuild-${randomUUID()}`,
        deadLetter: false,
        onPosition: ({ partition, offset }) => {
          const last = remaining.get(partition);
          if (last !== undefined && offset >= last) remaining.delete(partition);
          if (remaining.size === 0) resolve();
        },
      })
      .catch(reject);
  });
  return prisma.event.count();
}
