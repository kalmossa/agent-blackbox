import { Body, Controller, Get, HttpCode, Inject, Param, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import { AccessGuard, CurrentActor, Require, TenantId } from '../auth/access.guard.js';
import type { Actor } from '../auth/auth.service.js';
import { validate } from '../validate.js';
import { InvestigationService } from './investigation.service.js';

const startSchema = z.object({ question: z.string().trim().min(5).max(500).optional() });

@Controller('v1')
@UseGuards(AccessGuard)
export class InvestigationsController {
  constructor(
    @Inject(InvestigationService) private readonly investigations: InvestigationService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  @Get('investigator')
  @Require('READER')
  settings() {
    return this.investigations.settings();
  }

  @Get('sessions/:id/investigations')
  @Require('READER')
  list(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.investigations.list(tenantId, id);
  }

  /** Réservé à l'opérateur : une enquête peut coûter de l'argent et envoyer la session à un service extérieur. */
  @Post('sessions/:id/investigations')
  @HttpCode(202)
  @Require('OPERATOR')
  async start(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    const { question } = validate(startSchema, body);
    const started = await this.investigations.start(actor.tenantId, id, actor.name, question);
    await this.audit.write(actor.tenantId, actor.name, 'investigation', `${started.question} (${this.investigations.settings().destination})`);
    return started;
  }
}
