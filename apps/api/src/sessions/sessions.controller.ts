import {
  Controller,
  Get,
  Inject,
  type MessageEvent,
  NotFoundException,
  Param,
  Sse,
  UseGuards,
} from '@nestjs/common';
import { filter, interval, map, merge, type Observable } from 'rxjs';
import { ApiKeyGuard, RequireRole, TenantId } from '../auth/api-key.guard.js';
import { PrismaService } from '../prisma.service.js';
import { verifyChain } from '../projection/chain.js';
import { eventListSelect, toEventDto } from '../projection/event.dto.js';
import { Live } from '../stream/live.js';

@Controller('v1')
@UseGuards(ApiKeyGuard)
@RequireRole('OPERATOR')
export class SessionsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(Live) private readonly live: Live,
  ) {}

  @Get('sessions')
  async list(@TenantId() tenantId: string) {
    const [sessions, findings] = await Promise.all([
      this.prisma.session.findMany({
        where: { tenantId },
        orderBy: { lastEventAt: 'desc' },
        take: 200,
        omit: { tenantId: true, headHash: true },
      }),
      this.prisma.finding.groupBy({ by: ['sessionId'], where: { tenantId }, _count: true }),
    ]);
    const counts = new Map(findings.map((f) => [f.sessionId, f._count]));
    return sessions.map((s) => ({ ...s, findingCount: counts.get(s.id) ?? 0 }));
  }

  @Get('sessions/:id/events')
  async events(@TenantId() tenantId: string, @Param('id') id: string) {
    const session = await this.prisma.session.findUnique({
      where: { tenantId_id: { tenantId, id } },
      select: { events: { orderBy: { offset: 'asc' }, select: eventListSelect } },
    });
    if (!session) throw new NotFoundException();
    return session.events.map(toEventDto);
  }

  @Get('sessions/:id/findings')
  findings(@TenantId() tenantId: string, @Param('id') sessionId: string) {
    return this.prisma.finding.findMany({
      where: { tenantId, sessionId },
      orderBy: { occurredAt: 'asc' },
      omit: { tenantId: true },
    });
  }

  /** Recalcule toute la chaîne d'empreintes de la session. */
  @Get('sessions/:id/integrity')
  async integrity(@TenantId() tenantId: string, @Param('id') id: string) {
    const session = await this.prisma.session.findUnique({
      where: { tenantId_id: { tenantId, id } },
      include: { events: { orderBy: { offset: 'asc' } } },
    });
    if (!session) throw new NotFoundException();
    return verifyChain(session.events, session.headHash);
  }

  @Get('events/:id')
  async event(@TenantId() tenantId: string, @Param('id') id: string) {
    const event = await this.prisma.event.findUnique({
      where: { tenantId_id: { tenantId, id } },
      select: { payload: true, hash: true },
    });
    if (!event) throw new NotFoundException();
    return event;
  }

  @Sse('stream')
  stream(@TenantId() tenantId: string): Observable<MessageEvent> {
    return merge(
      this.live.pipe(
        filter((message) => message.tenantId === tenantId),
        map(({ type, data }) => ({ type, data })),
      ),
      interval(20_000).pipe(map(() => ({ type: 'ping', data: '' }))),
    );
  }
}
