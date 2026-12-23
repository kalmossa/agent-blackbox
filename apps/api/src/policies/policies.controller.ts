import { Body, Controller, Get, Inject, NotFoundException, Param, Put, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { ApiKeyGuard, RequireRole, TenantId } from '../auth/api-key.guard.js';
import { PrismaService } from '../prisma.service.js';
import { validate } from '../validate.js';
import { PolicyService } from './policy.service.js';
import { ACTIONS, RULES } from './rules.js';

@Controller('v1/policies')
@UseGuards(ApiKeyGuard)
@RequireRole('OPERATOR')
export class PoliciesController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(PolicyService) private readonly policies: PolicyService,
  ) {}

  @Get()
  async list(@TenantId() tenantId: string) {
    const settings = await this.policies.settings(tenantId);
    return RULES.map(({ id, title, description }) => ({ id, title, description, action: settings.get(id) }));
  }

  @Put(':id')
  async update(@TenantId() tenantId: string, @Param('id') ruleId: string, @Body() body: unknown) {
    if (!RULES.some((r) => r.id === ruleId)) throw new NotFoundException();
    const { action } = validate(z.object({ action: z.enum(ACTIONS) }), body);
    await this.prisma.policySetting.upsert({
      where: { tenantId_ruleId: { tenantId, ruleId } },
      update: { action },
      create: { tenantId, ruleId, action },
    });
    return { id: ruleId, action };
  }
}
