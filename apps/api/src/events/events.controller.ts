import { Body, Controller, HttpCode, Inject, Post, UseGuards } from '@nestjs/common';
import { AccessGuard, Require, TenantId } from '../auth/access.guard.js';
import { validate } from '../validate.js';
import { batchSchema, incomingEventSchema } from './event.schema.js';
import { IngestService } from './ingest.service.js';

/** 202 : l'événement est durable dans Kafka, pas encore visible dans PostgreSQL. */
@Controller('v1/events')
@UseGuards(AccessGuard)
@Require('SENSOR')
export class EventsController {
  constructor(@Inject(IngestService) private readonly ingest: IngestService) {}

  @Post()
  @HttpCode(202)
  async one(@TenantId() tenantId: string, @Body() body: unknown) {
    const event = validate(incomingEventSchema, body);
    await this.ingest.ingest(tenantId, [event]);
    return { id: event.id };
  }

  @Post('batch')
  @HttpCode(202)
  async batch(@TenantId() tenantId: string, @Body() body: unknown) {
    const { events } = validate(batchSchema, body);
    await this.ingest.ingest(tenantId, events);
    return { accepted: events.length };
  }
}
