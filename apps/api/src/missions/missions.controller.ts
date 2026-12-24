import { Body, Controller, Get, HttpCode, Inject, Param, Post, UseGuards } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { AccessGuard, CurrentActor, Require, TenantId } from '../auth/access.guard.js';
import type { Actor } from '../auth/auth.service.js';
import { validate } from '../validate.js';
import { continueSchema, createSchema, reportSchema, syncSchema } from './mission.schema.js';
import { MissionService } from './mission.service.js';

/** Confier du travail et décider du résultat : réservé à l'opérateur. */
@Controller('v1')
@UseGuards(AccessGuard)
@Require('OPERATOR')
export class MissionsController {
  constructor(
    @Inject(MissionService) private readonly missions: MissionService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  @Get('fleet')
  @Require('READER')
  fleet(@TenantId() tenantId: string) {
    return this.missions.fleet(tenantId);
  }

  @Get('missions')
  @Require('READER')
  list(@TenantId() tenantId: string) {
    return this.missions.list(tenantId);
  }

  @Get('missions/:id/diff')
  @Require('READER')
  diff(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.missions.diff(tenantId, id);
  }

  @Post('missions')
  async create(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.noted(actor, 'Confiée', await this.missions.create(actor, validate(createSchema, body)));
  }

  @Post('missions/:id/continue')
  async continue(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.noted(actor, 'Reprise', await this.missions.continue(actor, id, validate(continueSchema, body)));
  }

  @Post('missions/:id/stop')
  @HttpCode(200)
  async stop(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.noted(actor, 'Arrêtée', await this.missions.stop(actor, id));
  }

  @Post('missions/:id/keep')
  @HttpCode(200)
  async keep(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.noted(actor, 'Gardée', await this.missions.keep(actor, id));
  }

  @Post('missions/:id/discard')
  @HttpCode(200)
  async discard(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.noted(actor, 'Jetée', await this.missions.discard(actor, id));
  }

  private async noted<T extends { agent: string; project: string; instruction: string }>({ tenantId, name }: Actor, verb: string, mission: T) {
    await this.audit.write(tenantId, name, 'mission', `${verb} : ${mission.instruction.slice(0, 120)} (${mission.agent}, ${mission.project})`);
    return mission;
  }
}

/** Côté exécuteur. C'est lui qui appelle : aucun port à ouvrir sur le poste de travail. */
@Controller('v1/runner')
@UseGuards(AccessGuard)
@Require('RUNNER')
export class RunnerController {
  constructor(@Inject(MissionService) private readonly missions: MissionService) {}

  @Post('sync')
  @HttpCode(200)
  sync(@TenantId() tenantId: string, @Body() body: unknown) {
    return this.missions.sync(tenantId, validate(syncSchema, body));
  }

  @Post('missions/:id')
  @HttpCode(200)
  report(@TenantId() tenantId: string, @Param('id') id: string, @Body() body: unknown) {
    return this.missions.report(tenantId, id, validate(reportSchema, body));
  }
}
