import { Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { Journal } from '../journal/journal.js';
import { metrics } from '../metrics.js';
import { PolicyService, type Settings, type Verdict } from '../policies/policy.service.js';
import type { IncomingEvent, JournalEvent } from './event.schema.js';
import { redact } from './redact.js';

export type Ingested = { event: JournalEvent; verdict: Verdict };

@Injectable()
export class IngestService {
  constructor(
    @Inject(Journal) private readonly journal: Journal,
    @Inject(PolicyService) private readonly policies: PolicyService,
  ) {}

  async ingest(tenantId: string, incoming: IncomingEvent[]): Promise<Ingested[]> {
    const settings = await this.policies.settings(tenantId);
    const ingested = incoming.map((event) => this.prepare(tenantId, event, settings));
    await this.append(ingested.map((i) => i.event));
    metrics.events(ingested.length);
    return ingested;
  }

  async append(events: JournalEvent[]) {
    try {
      await this.journal.append(events);
    } catch {
      throw new ServiceUnavailableException('Journal indisponible');
    }
  }

  private prepare(tenantId: string, event: IncomingEvent, settings: Settings): Ingested {
    // Les règles voient le contenu d'origine, le journal seulement le contenu masqué.
    const verdict: Verdict =
      event.type === 'tool_request'
        ? this.policies.evaluate(
            {
              tool: event.tool ?? '',
              input: (event.payload.tool_input ?? {}) as Record<string, unknown>,
              cwd: event.cwd,
            },
            settings,
          )
        : { action: 'off', rules: [] };
    const payload = redact(event.payload) as Record<string, unknown>;
    return { event: { ...event, payload, tenantId, risks: verdict.rules.map((r) => r.id) }, verdict };
  }
}
