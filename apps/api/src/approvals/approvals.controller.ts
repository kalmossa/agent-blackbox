import {
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import { AccessGuard, CurrentActor, Require, TenantId } from '../auth/access.guard.js';
import type { Actor } from '../auth/auth.service.js';
import { incomingEventSchema } from '../events/event.schema.js';
import { PrismaService } from '../prisma.service.js';
import { validate } from '../validate.js';
import { ApprovalService, toApprovalDto } from './approval.service.js';

@Controller('v1')
@UseGuards(AccessGuard)
export class ApprovalsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalService) private readonly approvals: ApprovalService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  /** Appelé par le capteur avant chaque outil. Peut attendre la réponse d'une personne. */
  @Post('decisions')
  @HttpCode(200)
  @Require('SENSOR')
  decide(@TenantId() tenantId: string, @Body() body: unknown) {
    const schema = incomingEventSchema.extend({ type: z.literal('tool_request') });
    return this.approvals.decide(tenantId, validate(schema, body));
  }

  @Get('approvals')
  @Require('READER')
  async list(@TenantId() tenantId: string) {
    const approvals = await this.prisma.approval.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return approvals.map(toApprovalDto);
  }

  @Post('approvals/:id')
  @HttpCode(200)
  @Require('OPERATOR')
  async resolve(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    const { allow } = validate(z.object({ allow: z.boolean() }), body);
    const closed = await this.approvals.resolve(actor, id, allow);
    if (!closed) throw new ConflictException('Demande déjà tranchée ou expirée');
    await this.audit.write(actor.tenantId, actor.name, 'approval', `${allow ? 'Autorisé' : 'Refusé'} : ${closed.summary}`);
    return { id, allow };
  }
}
