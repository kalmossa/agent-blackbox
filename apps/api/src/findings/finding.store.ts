import { Inject, Injectable } from '@nestjs/common';
import type { FindingMessage } from '../events/event.schema.js';
import { metrics } from '../metrics.js';
import { PrismaService } from '../prisma.service.js';
import { Live } from '../stream/live.js';

@Injectable()
export class FindingStore {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(Live) private readonly live: Live,
  ) {}

  /** L'analyseur relit tout au démarrage et republie : l'identifiant évite les doublons. */
  async save(finding: FindingMessage) {
    const { count } = await this.prisma.finding.createMany({ data: [finding], skipDuplicates: true });
    if (count > 0) {
      metrics.finding(finding.detector);
      const { tenantId, ...data } = finding;
      this.live.next({ tenantId, type: 'finding', data });
    }
  }
}
