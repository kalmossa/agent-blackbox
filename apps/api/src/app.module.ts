import { Module } from '@nestjs/common';
import { CONFIG, loadConfig } from './config.js';
import { EventsController } from './events/events.controller.js';
import { HealthController } from './health.controller.js';
import { Journal } from './journal/journal.js';
import { PrismaService } from './prisma.service.js';
import { ProjectionWorker } from './projection/projection.worker.js';
import { Projector } from './projection/projector.js';
import { SessionsController } from './sessions/sessions.controller.js';

@Module({
  controllers: [EventsController, SessionsController, HealthController],
  providers: [
    { provide: CONFIG, useFactory: loadConfig },
    PrismaService,
    Journal,
    Projector,
    ProjectionWorker,
  ],
})
export class AppModule {}
