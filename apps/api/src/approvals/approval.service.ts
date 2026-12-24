import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { Inject, Injectable } from '@nestjs/common';
import type { Actor } from '../auth/auth.service.js';
import { CONFIG, type Config } from '../config.js';
import type { IncomingEvent, JournalEvent } from '../events/event.schema.js';
import { IngestService } from '../events/ingest.service.js';
import { summarize } from '../events/summary.js';
import type { Approval, Prisma } from '../generated/prisma/client.js';
import { metrics } from '../metrics.js';
import { PrismaService } from '../prisma.service.js';
import { Live } from '../stream/live.js';

const POLL_MS = 300;

/** `none` : la boîte noire n'a pas d'avis, l'agent suit son fonctionnement normal. */
export type Decision = { decision: 'none' | 'allow' | 'deny' | 'ask'; reason: string };

export const toApprovalDto = ({ tenantId: _, ...approval }: Approval) => approval;

@Injectable()
export class ApprovalService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(IngestService) private readonly ingest: IngestService,
    @Inject(Live) private readonly live: Live,
    @Inject(CONFIG) private readonly config: Pick<Config, 'APPROVAL_TIMEOUT_MS' | 'MISSION_APPROVAL_TIMEOUT_MS'>,
  ) {}

  /** Journalise la demande d'outil, puis répond avant que l'agent ne l'exécute. */
  async decide(tenantId: string, incoming: IncomingEvent): Promise<Decision> {
    const [ingested] = await this.ingest.ingest(tenantId, [incoming]);
    const { event, verdict } = ingested!;
    const titles = verdict.rules.map((r) => r.title).join(', ');

    if (verdict.action === 'deny') {
      const decision: Decision = { decision: 'deny', reason: `Refusé par la boîte noire : ${titles}.` };
      await this.record(event, decision, 'policy');
      return decision;
    }
    if (verdict.action !== 'ask') return { decision: 'none', reason: '' };

    const askedAt = Date.now();
    const { status, decidedBy } = await this.waitForHuman(event);
    metrics.approvalWait(Date.now() - askedAt);
    const decision: Decision =
      status === 'ALLOWED'
        ? { decision: 'allow', reason: `Autorisé par ${decidedBy} : ${titles}.` }
        : status === 'DENIED'
          ? { decision: 'deny', reason: `Refusé par ${decidedBy} : ${titles}.` }
          : { decision: 'ask', reason: `Personne n'a répondu à temps : ${titles}.` };
    await this.record(event, decision, decidedBy ?? 'timeout');
    return decision;
  }

  /** Rend la demande si cet appel l'a tranchée, rien si c'était déjà fait ou expiré. */
  resolve({ tenantId, name }: Actor, id: string, allow: boolean): Promise<Approval | undefined> {
    return this.close({ tenantId, id, expiresAt: { gt: new Date() } }, allow ? 'ALLOWED' : 'DENIED', name);
  }

  /** L'agent est arrêté : ses questions n'attendent plus de réponse. */
  async abandon(tenantId: string, sessionId: string) {
    const open = await this.prisma.approval.findMany({ where: { tenantId, sessionId, status: 'PENDING' }, select: { id: true } });
    for (const { id } of open) await this.close({ tenantId, id }, 'EXPIRED');
  }

  private async waitForHuman(event: JournalEvent) {
    const { tenantId, sessionId } = event;
    const mission = await this.prisma.mission.count({ where: { tenantId, id: sessionId, status: 'RUNNING' } });
    const patience = mission ? this.config.MISSION_APPROVAL_TIMEOUT_MS : this.config.APPROVAL_TIMEOUT_MS;
    const expiresAt = new Date(Date.now() + patience);
    const approval = await this.prisma.approval.create({
      data: {
        id: randomUUID(),
        tenantId,
        sessionId,
        tool: event.tool ?? '',
        summary: summarize(event),
        payload: (event.payload.tool_input ?? {}) as Prisma.InputJsonObject,
        rules: event.risks,
        expiresAt,
      },
    });
    this.live.next({ tenantId, type: 'approval', data: toApprovalDto(approval) });

    // On interroge la base, pas la mémoire : la réponse peut arriver sur un autre réplica.
    const { id } = approval;
    while (Date.now() < expiresAt.getTime()) {
      await sleep(POLL_MS);
      const current = await this.prisma.approval.findUniqueOrThrow({ where: { id } });
      if (current.status !== 'PENDING') return current;
    }
    await this.close({ tenantId, id }, 'EXPIRED');
    return this.prisma.approval.findUniqueOrThrow({ where: { id } });
  }

  /** Le filtre sur PENDING garantit une seule décision, même avec deux clics simultanés. */
  private async close(
    where: Prisma.ApprovalWhereInput,
    status: 'ALLOWED' | 'DENIED' | 'EXPIRED',
    decidedBy: string | null = null,
  ): Promise<Approval | undefined> {
    const [closed] = await this.prisma.approval.updateManyAndReturn({
      where: { ...where, status: 'PENDING' },
      data: { status, decidedAt: new Date(), decidedBy },
    });
    if (closed) this.live.next({ tenantId: closed.tenantId, type: 'approval', data: toApprovalDto(closed) });
    return closed;
  }

  private record(request: JournalEvent, { decision, reason }: Decision, decidedBy: string) {
    metrics.decision(decision);
    return this.ingest.append([
      {
        ...request,
        id: randomUUID(),
        type: 'decision',
        occurredAt: new Date().toISOString(),
        payload: { decision, reason, decidedBy, rules: request.risks },
        risks: [],
      },
    ]);
  }
}
