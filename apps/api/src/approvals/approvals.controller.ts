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
import { ApiKeyGuard, RequireRole, TenantId } from '../auth/api-key.guard.js';
import { incomingEventSchema } from '../events/event.schema.js';
import { PrismaService } from '../prisma.service.js';
import { validate } from '../validate.js';
import { ApprovalService, toApprovalDto } from './approval.service.js';

@Controller('v1')
@UseGuards(ApiKeyGuard)
export class ApprovalsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalService) private readonly approvals: ApprovalService,
  ) {}

  /** Appelé par le capteur avant chaque outil. Peut attendre la réponse d'une personne. */
  @Post('decisions')
  @HttpCode(200)
  @RequireRole('SENSOR')
  decide(@TenantId() tenantId: string, @Body() body: unknown) {
    const schema = incomingEventSchema.extend({ type: z.literal('tool_request') });
    return this.approvals.decide(tenantId, validate(schema, body));
  }

  @Get('approvals')
  @RequireRole('OPERATOR')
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
  @RequireRole('OPERATOR')
  async resolve(@TenantId() tenantId: string, @Param('id') id: string, @Body() body: unknown) {
    const { allow } = validate(z.object({ allow: z.boolean() }), body);
    if (!(await this.approvals.resolve(tenantId, id, allow))) {
      throw new ConflictException('Demande déjà tranchée ou expirée');
    }
    return { id, allow };
  }
}
