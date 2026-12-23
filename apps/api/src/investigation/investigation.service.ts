import { randomUUID } from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';
import {
  ConflictException, Inject, Injectable, Logger, NotFoundException, type OnApplicationBootstrap,
  type OnModuleDestroy, ServiceUnavailableException,
} from '@nestjs/common';
import { CONFIG, type Config } from '../config.js';
import type { Investigation, Prisma } from '../generated/prisma/client.js';
import { metrics } from '../metrics.js';
import { PrismaService } from '../prisma.service.js';
import { Live } from '../stream/live.js';
import { DEFAULT_QUESTION, investigate, InvestigationError } from './agent.js';
import { type Entry, Evidence, type Lead, type Payload } from './evidence.js';
import { createModel } from './model.js';

const TIMEOUT_MS = 10 * 60_000;

export const toInvestigationDto = ({ tenantId: _, trail, ...rest }: Investigation) => ({
  ...rest,
  trail: trail as Prisma.JsonArray,
});

@Injectable()
export class InvestigationService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(InvestigationService.name);
  private readonly jobs = new Map<string, { abort: AbortController; done: Promise<void> }>();

  constructor(
    @Inject(CONFIG) private readonly config: Config,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(Live) private readonly live: Live,
  ) {}

  /** Une enquête coupée par un arrêt ne reprend pas : on le dit, plutôt que de la laisser « en cours ». */
  async onApplicationBootstrap() {
    await this.prisma.investigation.updateMany({
      where: { status: 'RUNNING' },
      data: { status: 'FAILED', error: 'Enquête interrompue par un redémarrage.', finishedAt: new Date() },
    });
  }

  // Avant la fermeture de la base : chaque enquête doit pouvoir écrire qu’elle a été arrêtée.
  async onModuleDestroy() {
    for (const { abort } of this.jobs.values()) abort.abort();
    await Promise.all([...this.jobs.values()].map((job) => job.done));
  }

  /** Dit à l'interface si l'enquête est possible, et où part le contenu de la session. */
  settings() {
    const { INVESTIGATOR_MODEL: model, INVESTIGATOR_URL: url } = this.config;
    return { enabled: model !== '', model, destination: url ? new URL(url).host : 'api.anthropic.com' };
  }

  async list(tenantId: string, sessionId: string) {
    const found = await this.prisma.investigation.findMany({
      where: { tenantId, sessionId },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    return found.map(toInvestigationDto);
  }

  /** Rend la main tout de suite : le rapport arrive par le direct. */
  async start(tenantId: string, sessionId: string, requestedBy: string, question = DEFAULT_QUESTION) {
    if (!this.settings().enabled) throw new ServiceUnavailableException('Aucun modèle configuré.');
    // Une enquête coûte du temps, et de l'argent avec Claude : une à la fois par équipe.
    if (this.jobs.has(tenantId)) throw new ConflictException('Une enquête est déjà en cours.');
    const abort = new AbortController();
    const { promise: done, resolve: finish } = Promise.withResolvers<void>();
    // Réservé avant la première attente : deux clics simultanés ne lancent qu'une enquête.
    this.jobs.set(tenantId, { abort, done });
    const release = () => {
      this.jobs.delete(tenantId);
      finish();
    };
    try {
      const entries = await this.entries(tenantId, sessionId);
      const leads = await this.prisma.finding.findMany({
        where: { tenantId, sessionId },
        orderBy: { occurredAt: 'asc' },
        select: { title: true, detail: true, eventIds: true },
      });
      const row = await this.prisma.investigation.create({
        data: { id: randomUUID(), tenantId, sessionId, question, requestedBy, model: this.config.INVESTIGATOR_MODEL },
      });
      this.publish(row);
      void this.run(row, entries, leads, abort.signal)
        .catch((error) => this.logger.error(error))
        .finally(release);
      return toInvestigationDto(row);
    } catch (error) {
      release();
      throw error;
    }
  }

  private async entries(tenantId: string, sessionId: string): Promise<Entry[]> {
    const session = await this.prisma.session.findUnique({
      where: { tenantId_id: { tenantId, id: sessionId } },
      select: {
        events: {
          orderBy: { offset: 'asc' },
          select: { id: true, type: true, tool: true, toolUseId: true, summary: true, risks: true },
        },
      },
    });
    if (!session) throw new NotFoundException();
    return session.events as Entry[];
  }

  private async run(row: Investigation, entries: Entry[], leads: Lead[], stopped: AbortSignal) {
    const { tenantId, sessionId } = row;
    // Le tenant et la session sont fixés ici : aucun outil ne permet au modèle d'en choisir d'autres.
    const evidence = new Evidence(entries, async (ids) => {
      const events = await this.prisma.event.findMany({
        where: { tenantId, sessionId, id: { in: ids } },
        select: { id: true, payload: true },
      });
      return new Map(events.map((e) => [e.id, e.payload as Payload]));
    }, leads);
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    const trail: Prisma.JsonObject[] = [];
    let data: Prisma.InvestigationUpdateInput;
    try {
      const { report, usage } = await investigate({
        question: row.question,
        evidence,
        callModel: createModel(this.config, AbortSignal.any([stopped, timeout])),
        contextLimit: this.config.INVESTIGATOR_CONTEXT,
        onTrace: (trace) => {
          trail.push(trace as Prisma.JsonObject);
          this.publish({ ...row, trail });
        },
      });
      data = {
        status: 'DONE',
        report: report as unknown as Prisma.JsonObject,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
      };
    } catch (error) {
      data = { status: 'FAILED', error: stopped.aborted ? 'Enquête arrêtée.' : timeout.aborted ? 'Trop long : enquête arrêtée.' : explain(error) };
      if (!(error instanceof InvestigationError) && !stopped.aborted) this.logger.warn(`Enquête ${row.id} : ${error}`);
    }
    const saved = await this.prisma.investigation.update({
      where: { id: row.id },
      data: { ...data, trail, finishedAt: new Date() },
    });
    metrics.investigation(saved.status);
    this.publish(saved);
  }

  private publish(row: Investigation) {
    this.live.next({ tenantId: row.tenantId, type: 'investigation', data: toInvestigationDto(row) });
  }
}

/** Ce que la personne peut corriger. Le détail technique reste dans les journaux. */
function explain(error: unknown): string {
  if (error instanceof InvestigationError) return error.message;
  if (error instanceof Anthropic.AuthenticationError) return 'Clé d’API refusée : vérifie ANTHROPIC_API_KEY.';
  if (error instanceof Anthropic.NotFoundError) return 'Modèle introuvable : vérifie INVESTIGATOR_MODEL.';
  if (error instanceof Anthropic.RateLimitError) return 'Trop de demandes au modèle. Réessaie dans une minute.';
  if (error instanceof Anthropic.APIConnectionError) return 'Le modèle ne répond pas : vérifie qu’il est démarré.';
  if (error instanceof Anthropic.APIError) return `Le modèle a répondu une erreur (${error.status}).`;
  return 'Erreur inattendue pendant l’enquête.';
}
