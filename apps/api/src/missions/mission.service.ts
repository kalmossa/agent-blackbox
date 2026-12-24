import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { ConflictException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { z } from 'zod';
import type { Actor } from '../auth/auth.service.js';
import { ApprovalService } from '../approvals/approval.service.js';
import { CONFIG, type Config } from '../config.js';
import { maskSecrets } from '../events/redact.js';
import type { Mission, MissionStatus, Prisma } from '../generated/prisma/client.js';
import { InvestigationService } from '../investigation/investigation.service.js';
import { metrics } from '../metrics.js';
import { PrismaService } from '../prisma.service.js';
import { Live } from '../stream/live.js';
import type { continueSchema, createSchema, Report, RunnerAgent, RunnerProject, Sync } from './mission.schema.js';

/** L'exécuteur se manifeste toutes les 2 s. */
const OFFLINE_MS = 15_000;
const PROJECTION_WAIT_MS = 15_000;
/** Une enquête à la fois : celle-ci attend son tour. */
const TURN_WAIT_MS = 15 * 60_000;

/** États depuis lesquels chaque suite est permise. */
const FROM: Record<Report['status'], MissionStatus[]> = {
  // Une fusion qui échoue ne perd rien : le travail redevient « à relire ».
  REVIEW: ['RUNNING', 'KEEPING'],
  FAILED: ['RUNNING'],
  STOPPED: ['RUNNING'],
  KEPT: ['KEEPING'],
  DISCARDED: ['DISCARDED'],
};
const OVER: MissionStatus[] = ['REVIEW', 'STOPPED', 'FAILED'];

export type Job =
  | { kind: 'run'; mission: ReturnType<typeof toMissionDto>; previous: { id: string; instruction: string; answer: string | null; hasCopy: boolean }[] }
  | { kind: 'keep' | 'discard'; mission: ReturnType<typeof toMissionDto> };

/** Sans le diff, qui peut être long : il se lit mission par mission. */
export const toMissionDto = ({ tenantId: _, diff: __, ...mission }: Mission) => mission;

@Injectable()
export class MissionService {
  private readonly logger = new Logger(MissionService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(Live) private readonly live: Live,
    @Inject(ApprovalService) private readonly approvals: ApprovalService,
    @Inject(InvestigationService) private readonly investigations: InvestigationService,
    @Inject(CONFIG) private readonly config: Pick<Config, 'INVESTIGATOR_URL'>,
  ) {}

  async fleet(tenantId: string) {
    const runners = await this.prisma.runner.findMany({ where: { tenantId }, orderBy: { name: 'asc' }, omit: { tenantId: true } });
    return runners.map((r) => ({ ...r, online: isOnline(r.lastSeenAt) }));
  }

  async list(tenantId: string) {
    const missions = await this.prisma.mission.findMany({ where: { tenantId }, orderBy: { createdAt: 'desc' }, take: 100 });
    return missions.map(toMissionDto);
  }

  async diff(tenantId: string, id: string) {
    const mission = await this.prisma.mission.findFirst({ where: { tenantId, id }, select: { diff: true } });
    if (!mission) throw new NotFoundException();
    return { diff: mission.diff ?? '' };
  }

  async create({ tenantId, name }: Actor, input: z.infer<typeof createSchema>) {
    await this.requireAgent(tenantId, input);
    return this.save(await this.prisma.mission.create({ data: { id: randomUUID(), tenantId, requestedBy: name, ...input } }));
  }

  /** « Fais corriger » : une nouvelle mission, qui part du travail déjà fait. */
  async continue({ tenantId, name }: Actor, id: string, { instruction, agent }: z.infer<typeof continueSchema>) {
    const parent = await this.prisma.mission.findFirst({ where: { tenantId, id } });
    if (!parent) throw new NotFoundException();
    const { runner, project } = parent;
    const next = { runner, project, agent: agent ?? parent.agent };
    await this.requireAgent(tenantId, next);
    const [closed, child] = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.mission.updateManyAndReturn({
        where: { tenantId, id, status: { in: OVER } },
        data: { status: 'CONTINUED', decidedBy: name },
      });
      if (!updated[0]) throw new ConflictException('Cette mission ne peut plus être reprise.');
      return [updated[0], await tx.mission.create({ data: { id: randomUUID(), tenantId, requestedBy: name, parentId: id, instruction, ...next } })];
    });
    this.save(closed);
    return this.save(child);
  }

  /** En attente : annulée tout de suite. En cours : l'exécuteur l'arrête à son prochain passage. */
  async stop({ tenantId, name }: Actor, id: string) {
    return (
      (await this.move({ tenantId, id, status: 'QUEUED' }, { status: 'STOPPED', decidedBy: name, finishedAt: new Date() })) ??
      (await this.move({ tenantId, id, status: 'RUNNING' }, { stopRequested: true })) ??
      refuse('Cette mission est déjà terminée.')
    );
  }

  async keep({ tenantId, name }: Actor, id: string) {
    return (await this.move({ tenantId, id, status: 'REVIEW' }, { status: 'KEEPING', decidedBy: name })) ?? refuse('Il n’y a rien à garder.');
  }

  async discard({ tenantId, name }: Actor, id: string) {
    return (await this.move({ tenantId, id, status: { in: OVER } }, { status: 'DISCARDED', decidedBy: name })) ?? refuse('Cette mission est déjà traitée.');
  }

  /** L'exécuteur dit ce qu'il sait faire, et repart avec le prochain travail. */
  async sync(tenantId: string, { name, agents, projects, current }: Sync): Promise<{ job: Job | null; stop: boolean }> {
    const seen = { agents, projects, lastSeenAt: new Date() };
    await this.prisma.runner.upsert({
      where: { tenantId_name: { tenantId, name } },
      update: seen,
      create: { tenantId, name, ...seen },
    });
    const mine = { tenantId, runner: name };
    if (current) {
      const running = await this.prisma.mission.findFirst({ where: { ...mine, id: current }, select: { status: true, stopRequested: true } });
      return { job: null, stop: !running || running.status !== 'RUNNING' || running.stopRequested };
    }
    // Il ne travaille sur rien : une mission encore « en cours » a été coupée par un arrêt.
    const lost = await this.prisma.mission.findMany({ where: { ...mine, status: 'RUNNING' }, select: { id: true } });
    for (const { id } of lost) {
      await this.move({ tenantId, id, status: 'RUNNING' }, { status: 'FAILED', note: 'L’exécuteur s’est arrêté pendant la mission.', finishedAt: new Date() });
      await this.approvals.abandon(tenantId, id);
    }
    return { job: await this.next(mine), stop: false };
  }

  async report(tenantId: string, id: string, { status, ...result }: Report) {
    const { answer, diff, check, files, note, hasCopy } = result;
    const saved = await this.move(
      { tenantId, id, status: { in: FROM[status] } },
      {
        status,
        ...(note !== undefined && { note: maskSecrets(note) }),
        ...(answer !== undefined && { answer: maskSecrets(answer) }),
        ...(diff !== undefined && { diff: maskSecrets(diff) }),
        ...(check && { check: { ...check, output: maskSecrets(check.output) } }),
        ...(files && { files }),
        ...(hasCopy !== undefined && { hasCopy }),
        ...(status !== 'DISCARDED' && status !== 'KEPT' && { finishedAt: new Date() }),
      },
    );
    if (!saved) refuse('Cette mission a changé d’état.');
    await this.approvals.abandon(tenantId, id);
    metrics.mission(status);
    if (status === 'REVIEW' && answer !== undefined) void this.verify(tenantId, id).catch((error) => this.logger.warn(`Vérification ${id} : ${error}`));
    return saved;
  }

  /** Un second agent contrôle ce que le premier annonce. Seulement avec un modèle local : rien à payer, rien d'envoyé. */
  private async verify(tenantId: string, id: string) {
    if (!this.config.INVESTIGATOR_URL || !this.investigations.settings().enabled) return;
    // La session passe par Kafka : on attend que sa fin soit enregistrée.
    const deadline = Date.now() + PROJECTION_WAIT_MS;
    while (Date.now() < deadline) {
      const session = await this.prisma.session.findUnique({ where: { tenantId_id: { tenantId, id } }, select: { status: true } });
      if (session?.status === 'ENDED') break;
      await sleep(300);
    }
    for (const turn = Date.now() + TURN_WAIT_MS; ; await sleep(2_000)) {
      try {
        return void (await this.investigations.start(tenantId, id, 'boîte noire'));
      } catch (error) {
        if (!(error instanceof ConflictException) || Date.now() > turn) throw error;
      }
    }
  }

  private async next(mine: { tenantId: string; runner: string }): Promise<Job | null> {
    const { tenantId } = mine;
    const [decided] = await this.prisma.mission.findMany({
      where: { ...mine, OR: [{ status: 'KEEPING' }, { status: 'DISCARDED', hasCopy: true }] },
      orderBy: { createdAt: 'asc' },
      take: 1,
    });
    if (decided) return { kind: decided.status === 'KEEPING' ? 'keep' : 'discard', mission: toMissionDto(decided) };

    const waiting = await this.prisma.mission.findFirst({ where: { ...mine, status: 'QUEUED' }, orderBy: { createdAt: 'asc' } });
    if (!waiting) return null;
    const mission = await this.move({ tenantId, id: waiting.id, status: 'QUEUED' }, { status: 'RUNNING', startedAt: new Date(), hasCopy: true });
    return mission ? { kind: 'run', mission, previous: await this.ancestors(waiting) } : null;
  }

  /** Les missions dont celle-ci est la suite, de la plus ancienne à la plus récente. */
  private async ancestors({ tenantId, parentId }: Mission) {
    const found = [];
    for (let id = parentId; id; ) {
      const parent = await this.prisma.mission.findFirst({ where: { tenantId, id } });
      if (!parent) break;
      const { instruction, answer, hasCopy } = parent;
      found.unshift({ id, instruction, answer, hasCopy });
      id = parent.parentId;
    }
    return found;
  }

  private async requireAgent(tenantId: string, wanted: { runner: string; agent: string; project: string }) {
    const runner = await this.prisma.runner.findUnique({ where: { tenantId_name: { tenantId, name: wanted.runner } } });
    if (!runner || !isOnline(runner.lastSeenAt)) refuse('L’exécuteur est éteint.');
    const agent = (runner!.agents as RunnerAgent[]).find((a) => a.id === wanted.agent);
    if (!agent?.ready) refuse('Cet agent n’est pas prêt.');
    if (!(runner!.projects as RunnerProject[]).some((p) => p.name === wanted.project)) refuse('Ce projet n’est pas déclaré.');
  }

  /** Change l'état seulement si la mission est encore dans celui attendu : deux clics ne font qu'une action. */
  private async move(where: Prisma.MissionWhereInput, data: Prisma.MissionUpdateManyMutationInput) {
    const [moved] = await this.prisma.mission.updateManyAndReturn({ where, data });
    return moved && this.save(moved);
  }

  private save(mission: Mission) {
    const data = toMissionDto(mission);
    this.live.next({ tenantId: mission.tenantId, type: 'mission', data });
    return data;
  }
}

const isOnline = (at: Date) => Date.now() - at.getTime() < OFFLINE_MS;
const refuse = (message: string): never => {
  throw new ConflictException(message);
};
