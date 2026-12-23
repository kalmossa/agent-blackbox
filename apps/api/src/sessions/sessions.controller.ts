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
import { ApiKeyGuard, TenantId } from '../auth/api-key.guard.js';
import { PrismaService } from '../prisma.service.js';
import { type EventRow, Projector } from '../projection/projector.js';

// Un BigInt ne passe pas en JSON.
const toDto = ({ tenantId: _, offset, ...event }: EventRow) => ({
  ...event,
  offset: offset.toString(),
});

@Controller('v1')
@UseGuards(ApiKeyGuard)
export class SessionsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(Projector) private readonly projector: Projector,
  ) {}

  @Get('sessions')
  async list(@TenantId() tenantId: string) {
    const sessions = await this.prisma.session.findMany({
      where: { tenantId },
      orderBy: { lastEventAt: 'desc' },
      take: 100,
      include: { _count: { select: { events: true } } },
    });
    return sessions.map(({ tenantId: _, _count, ...s }) => ({ ...s, eventCount: _count.events }));
  }

  @Get('sessions/:id/events')
  async events(@TenantId() tenantId: string, @Param('id') id: string) {
    const session = await this.prisma.session.findUnique({
      where: { tenantId_id: { tenantId, id } },
      include: { events: { orderBy: { offset: 'asc' } } },
    });
    if (!session) throw new NotFoundException();
    return session.events.map(toDto);
  }

  @Sse('stream')
  stream(@TenantId() tenantId: string): Observable<MessageEvent> {
    return merge(
      this.projector.projected.pipe(
        filter((event) => event.tenantId === tenantId),
        map((event) => ({ data: toDto(event) })),
      ),
      interval(20_000).pipe(map(() => ({ type: 'ping', data: '' }))),
    );
  }
}
