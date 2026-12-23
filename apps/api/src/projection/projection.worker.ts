import { Inject, Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { CONFIG, type Config } from '../config.js';
import { findingSchema } from '../events/event.schema.js';
import { FindingStore } from '../findings/finding.store.js';
import { Journal } from '../journal/journal.js';
import { Projector } from './projector.js';

@Injectable()
export class ProjectionWorker implements OnApplicationBootstrap {
  constructor(
    @Inject(Journal) private readonly journal: Journal,
    @Inject(Projector) private readonly projector: Projector,
    @Inject(FindingStore) private readonly findings: FindingStore,
    @Inject(CONFIG) private readonly config: Pick<Config, 'KAFKA_GROUP'>,
  ) {}

  async onApplicationBootstrap() {
    await this.journal.consumeEvents((entries) => this.projector.apply(entries), {
      groupId: this.config.KAFKA_GROUP,
    });
    await this.journal.consume(
      this.journal.findingsTopic,
      findingSchema,
      async (entries) => {
        for (const { value } of entries) await this.findings.save(value);
      },
      { groupId: `${this.config.KAFKA_GROUP}-findings` },
    );
  }
}
