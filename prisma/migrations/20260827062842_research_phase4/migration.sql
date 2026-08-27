-- CreateEnum
CREATE TYPE "WorkflowType" AS ENUM ('COMPANY_RESEARCH');

-- CreateEnum
CREATE TYPE "WorkflowStatus" AS ENUM ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "EvidenceSourceType" AS ENUM ('WEBSITE_PAGE', 'PUBLIC_PROFILE', 'SEARCH_RESULT', 'MANUAL');

-- CreateEnum
CREATE TYPE "ProblemConfidenceTier" AS ENUM ('CONFIRMED_OBSERVATION', 'STRONG_INFERENCE', 'WEAK_INFERENCE');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ActivityType" ADD VALUE 'RESEARCH_STARTED';
ALTER TYPE "ActivityType" ADD VALUE 'RESEARCH_FAILED';

-- CreateTable
CREATE TABLE "WorkflowRun" (
    "id" TEXT NOT NULL,
    "workflowType" "WorkflowType" NOT NULL,
    "companyId" TEXT NOT NULL,
    "leadId" TEXT,
    "status" "WorkflowStatus" NOT NULL DEFAULT 'QUEUED',
    "currentStage" TEXT,
    "progress" INTEGER NOT NULL DEFAULT 0,
    "n8nExecutionId" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "errorMessage" TEXT,
    "retryCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkflowRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResearchReport" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "workflowRunId" TEXT,
    "summary" TEXT,
    "businessModel" TEXT,
    "services" TEXT,
    "targetCustomers" TEXT,
    "industryNotes" TEXT,
    "observedProcesses" JSONB,
    "technology" JSONB,
    "customerExperience" TEXT,
    "automationOpportunities" JSONB,
    "unknowns" TEXT[],
    "researchConfidence" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResearchReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebsiteAudit" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "researchReportId" TEXT,
    "overallScore" INTEGER,
    "designScore" INTEGER,
    "uxScore" INTEGER,
    "mobileScore" INTEGER,
    "performanceScore" INTEGER,
    "conversionScore" INTEGER,
    "contentScore" INTEGER,
    "trustScore" INTEGER,
    "technicalScore" INTEGER,
    "topProblems" JSONB,
    "recommendedImprovements" JSONB,
    "reasoning" TEXT,
    "methodologyNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WebsiteAudit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Evidence" (
    "id" TEXT NOT NULL,
    "researchReportId" TEXT,
    "websiteAuditId" TEXT,
    "statement" TEXT NOT NULL,
    "sourceUrl" TEXT,
    "sourceType" "EvidenceSourceType" NOT NULL,
    "confidence" INTEGER NOT NULL,
    "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Evidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Problem" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "researchReportId" TEXT NOT NULL,
    "statement" TEXT NOT NULL,
    "whyItMatters" TEXT,
    "potentialImpact" TEXT,
    "confidence" INTEGER NOT NULL,
    "confidenceTier" "ProblemConfidenceTier" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Problem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProblemEvidence" (
    "problemId" TEXT NOT NULL,
    "evidenceId" TEXT NOT NULL,

    CONSTRAINT "ProblemEvidence_pkey" PRIMARY KEY ("problemId","evidenceId")
);

-- CreateIndex
CREATE INDEX "WorkflowRun_companyId_createdAt_idx" ON "WorkflowRun"("companyId", "createdAt");

-- CreateIndex
CREATE INDEX "WorkflowRun_leadId_createdAt_idx" ON "WorkflowRun"("leadId", "createdAt");

-- CreateIndex
CREATE INDEX "WorkflowRun_status_idx" ON "WorkflowRun"("status");

-- CreateIndex
CREATE UNIQUE INDEX "ResearchReport_workflowRunId_key" ON "ResearchReport"("workflowRunId");

-- CreateIndex
CREATE INDEX "ResearchReport_companyId_createdAt_idx" ON "ResearchReport"("companyId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "WebsiteAudit_researchReportId_key" ON "WebsiteAudit"("researchReportId");

-- CreateIndex
CREATE INDEX "WebsiteAudit_companyId_createdAt_idx" ON "WebsiteAudit"("companyId", "createdAt");

-- CreateIndex
CREATE INDEX "Evidence_researchReportId_idx" ON "Evidence"("researchReportId");

-- CreateIndex
CREATE INDEX "Evidence_websiteAuditId_idx" ON "Evidence"("websiteAuditId");

-- CreateIndex
CREATE INDEX "Problem_companyId_createdAt_idx" ON "Problem"("companyId", "createdAt");

-- CreateIndex
CREATE INDEX "Problem_researchReportId_idx" ON "Problem"("researchReportId");

-- AddForeignKey
ALTER TABLE "WorkflowRun" ADD CONSTRAINT "WorkflowRun_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowRun" ADD CONSTRAINT "WorkflowRun_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResearchReport" ADD CONSTRAINT "ResearchReport_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebsiteAudit" ADD CONSTRAINT "WebsiteAudit_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebsiteAudit" ADD CONSTRAINT "WebsiteAudit_researchReportId_fkey" FOREIGN KEY ("researchReportId") REFERENCES "ResearchReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Evidence" ADD CONSTRAINT "Evidence_researchReportId_fkey" FOREIGN KEY ("researchReportId") REFERENCES "ResearchReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Evidence" ADD CONSTRAINT "Evidence_websiteAuditId_fkey" FOREIGN KEY ("websiteAuditId") REFERENCES "WebsiteAudit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Problem" ADD CONSTRAINT "Problem_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Problem" ADD CONSTRAINT "Problem_researchReportId_fkey" FOREIGN KEY ("researchReportId") REFERENCES "ResearchReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProblemEvidence" ADD CONSTRAINT "ProblemEvidence_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProblemEvidence" ADD CONSTRAINT "ProblemEvidence_evidenceId_fkey" FOREIGN KEY ("evidenceId") REFERENCES "Evidence"("id") ON DELETE CASCADE ON UPDATE CASCADE;
