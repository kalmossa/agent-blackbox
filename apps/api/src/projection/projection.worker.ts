import { Inject, Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { Journal } from '../journal/journal.js';
import { Projector } from './projector.js';

@Injectable()
export class ProjectionWorker implements OnApplicationBootstrap {
  constructor(
    @Inject(Journal) private readonly journal: Journal,
    @Inject(Projector) private readonly projector: Projector,
  ) {}

  async onApplicationBootstrap() {
    await this.journal.consume((event, position) => this.projector.apply(event, position));
  }
}
