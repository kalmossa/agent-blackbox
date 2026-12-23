import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma.service.js';
import { type Entry, Evidence, type Payload } from './evidence.js';

@Injectable()
export class EvidenceService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** Le tenant et la session sont fixés ici : ce qui en sort ne permet pas d'en lire d'autres. */
  async open(tenantId: string, sessionId: string): Promise<Evidence | null> {
    const [session, leads] = await Promise.all([
      this.prisma.session.findUnique({
        where: { tenantId_id: { tenantId, id: sessionId } },
        select: {
          events: {
            orderBy: { offset: 'asc' },
            select: { id: true, type: true, tool: true, toolUseId: true, summary: true, risks: true },
          },
        },
      }),
      this.prisma.finding.findMany({
        where: { tenantId, sessionId },
        orderBy: { occurredAt: 'asc' },
        select: { detector: true, title: true, detail: true, eventIds: true },
      }),
    ]);
    if (!session) return null;
    const load = async (ids: string[]) => {
      const events = await this.prisma.event.findMany({
        where: { tenantId, sessionId, id: { in: ids } },
        select: { id: true, payload: true },
      });
      return new Map(events.map((e) => [e.id, e.payload as Payload]));
    };
    return new Evidence(session.events as Entry[], load, leads);
  }
}
