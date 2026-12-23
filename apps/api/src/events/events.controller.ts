import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  Inject,
  Post,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { ApiKeyGuard, TenantId } from '../auth/api-key.guard.js';
import { Journal } from '../journal/journal.js';
import { incomingEventSchema } from './event.schema.js';
import { redact } from './redact.js';

@Controller('v1/events')
@UseGuards(ApiKeyGuard)
export class EventsController {
  constructor(@Inject(Journal) private readonly journal: Journal) {}

  /** 202 : l'événement est durable dans Kafka, pas encore visible dans PostgreSQL. */
  @Post()
  @HttpCode(202)
  async ingest(@TenantId() tenantId: string, @Body() body: unknown) {
    const parsed = incomingEventSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.issues);
    const payload = redact(parsed.data.payload) as Record<string, unknown>;
    try {
      await this.journal.append({ ...parsed.data, payload, tenantId });
    } catch {
      throw new ServiceUnavailableException('Journal indisponible');
    }
    return { id: parsed.data.id };
  }
}
