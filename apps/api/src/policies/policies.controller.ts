import { Body, Controller, Get, Inject, NotFoundException, Param, Put, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import { AccessGuard, CurrentActor, Require, TenantId } from '../auth/access.guard.js';
import type { Actor } from '../auth/auth.service.js';
import { PrismaService } from '../prisma.service.js';
import { validate } from '../validate.js';
import { PolicyService } from './policy.service.js';
import { ACTIONS, RULES } from './rules.js';

@Controller('v1/policies')
@UseGuards(AccessGuard)
@Require('READER')
export class PoliciesController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(PolicyService) private readonly policies: PolicyService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  @Get()
  async list(@TenantId() tenantId: string) {
    const settings = await this.policies.settings(tenantId);
    return RULES.map(({ id, title, description }) => ({ id, title, description, action: settings.get(id) }));
  }

  @Put(':id')
  @Require('OPERATOR')
  async update(@CurrentActor() { tenantId, name }: Actor, @Param('id') ruleId: string, @Body() body: unknown) {
    if (!RULES.some((r) => r.id === ruleId)) throw new NotFoundException();
    const { action } = validate(z.object({ action: z.enum(ACTIONS) }), body);
    await this.prisma.policySetting.upsert({
      where: { tenantId_ruleId: { tenantId, ruleId } },
      update: { action },
      create: { tenantId, ruleId, action },
    });
    await this.audit.write(tenantId, name, 'policy', `${ruleId} : ${action}`);
    return { id: ruleId, action };
  }
}
