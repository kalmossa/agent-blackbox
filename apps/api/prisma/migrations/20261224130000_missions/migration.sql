ALTER TYPE "KeyAccess" ADD VALUE 'RUNNER';

CREATE TYPE "MissionStatus" AS ENUM ('QUEUED', 'RUNNING', 'REVIEW', 'KEEPING', 'KEPT', 'DISCARDED', 'CONTINUED', 'STOPPED', 'FAILED');

CREATE TABLE "Runner" (
  "tenantId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "agents" JSONB NOT NULL,
  "projects" JSONB NOT NULL,
  "lastSeenAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Runner_pkey" PRIMARY KEY ("tenantId", "name"),
  CONSTRAINT "Runner_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "Mission" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "runner" TEXT NOT NULL,
  "agent" TEXT NOT NULL,
  "project" TEXT NOT NULL,
  "instruction" TEXT NOT NULL,
  "parentId" TEXT,
  "status" "MissionStatus" NOT NULL DEFAULT 'QUEUED',
  "stopRequested" BOOLEAN NOT NULL DEFAULT false,
  "answer" TEXT,
  "diff" TEXT,
  "files" JSONB NOT NULL DEFAULT '[]',
  "check" JSONB,
  "note" TEXT,
  "hasCopy" BOOLEAN NOT NULL DEFAULT false,
  "requestedBy" TEXT NOT NULL,
  "decidedBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "startedAt" TIMESTAMP(3),
  "finishedAt" TIMESTAMP(3),
  CONSTRAINT "Mission_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Mission_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "Mission_tenantId_createdAt_idx" ON "Mission"("tenantId", "createdAt" DESC);
CREATE INDEX "Mission_tenantId_runner_status_idx" ON "Mission"("tenantId", "runner", "status");
