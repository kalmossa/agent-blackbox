import { Module } from '@nestjs/common';
import { ApprovalService } from './approvals/approval.service.js';
import { ApprovalsController } from './approvals/approvals.controller.js';
import { AuditService } from './audit/audit.service.js';
import { AuthController } from './auth/auth.controller.js';
import { AuthService } from './auth/auth.service.js';
import { CONFIG, loadConfig } from './config.js';
import { EventsController } from './events/events.controller.js';
import { IngestService } from './events/ingest.service.js';
import { FindingStore } from './findings/finding.store.js';
import { HealthController } from './health.controller.js';
import { EvidenceService } from './investigation/evidence.service.js';
import { InvestigationService } from './investigation/investigation.service.js';
import { InvestigationsController } from './investigation/investigations.controller.js';
import { Journal } from './journal/journal.js';
import { McpController } from './mcp/mcp.controller.js';
import { BlackboxMcp } from './mcp/mcp.server.js';
import { MissionService } from './missions/mission.service.js';
import { MissionsController, RunnerController } from './missions/missions.controller.js';
import { OtlpController } from './otlp/otlp.controller.js';
import { PoliciesController } from './policies/policies.controller.js';
import { PolicyService } from './policies/policy.service.js';
import { PrismaService } from './prisma.service.js';
import { ProjectionWorker } from './projection/projection.worker.js';
import { Projector } from './projection/projector.js';
import { SessionsController } from './sessions/sessions.controller.js';
import { Live } from './stream/live.js';

@Module({
  controllers: [
    AuthController,
    EventsController,
    OtlpController,
    ApprovalsController,
    PoliciesController,
    SessionsController,
    InvestigationsController,
    MissionsController,
    RunnerController,
    McpController,
    HealthController,
  ],
  providers: [
    { provide: CONFIG, useFactory: loadConfig },
    PrismaService,
    AuditService,
    AuthService,
    Journal,
    Live,
    PolicyService,
    IngestService,
    ApprovalService,
    Projector,
    FindingStore,
    ProjectionWorker,
    EvidenceService,
    InvestigationService,
    MissionService,
    BlackboxMcp,
  ],
})
export class AppModule {}
