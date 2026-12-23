import { BadRequestException, Body, Controller, HttpCode, Inject, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AccessGuard, Require, TenantId } from '../auth/access.guard.js';
import { IngestService } from '../events/ingest.service.js';
import { decodeSpans, type Span } from './decode.js';
import { toEvents } from './genai.js';

const BINARY = 'application/x-protobuf';

/** L'adresse standard où tout SDK OpenTelemetry envoie ses traces. */
@Controller('v1/traces')
@UseGuards(AccessGuard)
@Require('SENSOR')
export class OtlpController {
  constructor(@Inject(IngestService) private readonly ingest: IngestService) {}

  @Post()
  @HttpCode(200)
  async traces(
    @TenantId() tenantId: string,
    @Body() body: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    let spans: Span[];
    try {
      spans = decodeSpans(body);
    } catch {
      throw new BadRequestException('Traces OpenTelemetry illisibles.');
    }
    const { events, rejected } = toEvents(spans);
    if (events.length) await this.ingest.ingest(tenantId, events);
    if (req.is(BINARY)) {
      // Une réponse vide veut dire « tout est accepté » dans ce format.
      res.type(BINARY);
      return Buffer.alloc(0);
    }
    return rejected ? { partialSuccess: { rejectedSpans: String(rejected), errorMessage: 'Champs trop longs ou dates invalides.' } } : {};
  }
}
