-- CreateEnum
CREATE TYPE "ClientReportStatus" AS ENUM ('GENERATING', 'PENDING_APPROVAL', 'APPROVED', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "ReportEventType" AS ENUM ('VIEWED', 'CTA_CLICKED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ActivityType" ADD VALUE 'CLIENT_REPORT_GENERATED';
ALTER TYPE "ActivityType" ADD VALUE 'CLIENT_REPORT_APPROVED';
ALTER TYPE "ActivityType" ADD VALUE 'CLIENT_REPORT_PUBLISHED';
ALTER TYPE "ActivityType" ADD VALUE 'CLIENT_REPORT_REVOKED';

-- AlterTable
ALTER TABLE "Evidence" ADD COLUMN     "section" TEXT;

-- CreateTable
CREATE TABLE "SolutionMatch" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "researchReportId" TEXT NOT NULL,
    "problemId" TEXT,
    "agentId" TEXT NOT NULL,
    "matchScore" INTEGER NOT NULL,
    "reasoning" TEXT NOT NULL,
    "rank" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SolutionMatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesIntelligence" (
    "id" TEXT NOT NULL,
    "researchReportId" TEXT NOT NULL,
    "opportunityScore" INTEGER NOT NULL,
    "salesAngle" TEXT NOT NULL,
    "primaryProblemId" TEXT,
    "secondaryProblemId" TEXT,
    "recommendedCta" TEXT NOT NULL,
    "likelyObjections" JSONB NOT NULL,
    "talkingPoints" JSONB NOT NULL,
    "internalNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalesIntelligence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientReport" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "researchReportId" TEXT NOT NULL,
    "status" "ClientReportStatus" NOT NULL DEFAULT 'GENERATING',
    "publicToken" TEXT,
    "ctaUrl" TEXT,
    "ctaLabel" TEXT,
    "publishedVersionId" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClientReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientReportVersion" (
    "id" TEXT NOT NULL,
    "clientReportId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "content" JSONB NOT NULL,
    "changeNote" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClientReportVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReportEvent" (
    "id" TEXT NOT NULL,
    "clientReportId" TEXT NOT NULL,
    "type" "ReportEventType" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReportEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SolutionMatch_companyId_idx" ON "SolutionMatch"("companyId");

-- CreateIndex
CREATE INDEX "SolutionMatch_researchReportId_idx" ON "SolutionMatch"("researchReportId");

-- CreateIndex
CREATE UNIQUE INDEX "SalesIntelligence_researchReportId_key" ON "SalesIntelligence"("researchReportId");

-- CreateIndex
CREATE UNIQUE INDEX "ClientReport_publicToken_key" ON "ClientReport"("publicToken");

-- CreateIndex
CREATE UNIQUE INDEX "ClientReport_publishedVersionId_key" ON "ClientReport"("publishedVersionId");

-- CreateIndex
CREATE INDEX "ClientReport_companyId_idx" ON "ClientReport"("companyId");

-- CreateIndex
CREATE INDEX "ClientReport_status_idx" ON "ClientReport"("status");

-- CreateIndex
CREATE UNIQUE INDEX "ClientReportVersion_clientReportId_versionNumber_key" ON "ClientReportVersion"("clientReportId", "versionNumber");

-- CreateIndex
CREATE INDEX "ReportEvent_clientReportId_createdAt_idx" ON "ReportEvent"("clientReportId", "createdAt");

-- AddForeignKey
ALTER TABLE "SolutionMatch" ADD CONSTRAINT "SolutionMatch_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SolutionMatch" ADD CONSTRAINT "SolutionMatch_researchReportId_fkey" FOREIGN KEY ("researchReportId") REFERENCES "ResearchReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SolutionMatch" ADD CONSTRAINT "SolutionMatch_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SolutionMatch" ADD CONSTRAINT "SolutionMatch_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "Agent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesIntelligence" ADD CONSTRAINT "SalesIntelligence_researchReportId_fkey" FOREIGN KEY ("researchReportId") REFERENCES "ResearchReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesIntelligence" ADD CONSTRAINT "SalesIntelligence_primaryProblemId_fkey" FOREIGN KEY ("primaryProblemId") REFERENCES "Problem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesIntelligence" ADD CONSTRAINT "SalesIntelligence_secondaryProblemId_fkey" FOREIGN KEY ("secondaryProblemId") REFERENCES "Problem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientReport" ADD CONSTRAINT "ClientReport_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientReport" ADD CONSTRAINT "ClientReport_researchReportId_fkey" FOREIGN KEY ("researchReportId") REFERENCES "ResearchReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientReport" ADD CONSTRAINT "ClientReport_publishedVersionId_fkey" FOREIGN KEY ("publishedVersionId") REFERENCES "ClientReportVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientReport" ADD CONSTRAINT "ClientReport_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientReportVersion" ADD CONSTRAINT "ClientReportVersion_clientReportId_fkey" FOREIGN KEY ("clientReportId") REFERENCES "ClientReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportEvent" ADD CONSTRAINT "ReportEvent_clientReportId_fkey" FOREIGN KEY ("clientReportId") REFERENCES "ClientReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;
