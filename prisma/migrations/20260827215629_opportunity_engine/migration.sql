-- CreateEnum
CREATE TYPE "OpportunityTier" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'VERY_HIGH');

-- CreateTable
CREATE TABLE "Opportunity" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "leadId" TEXT,
    "researchReportId" TEXT NOT NULL,
    "businessFitScore" INTEGER NOT NULL,
    "problemSeverityScore" INTEGER NOT NULL,
    "solutionFitScore" INTEGER NOT NULL,
    "budgetPotentialScore" INTEGER NOT NULL,
    "evidenceConfidenceScore" INTEGER NOT NULL,
    "contactabilityScore" INTEGER NOT NULL,
    "totalScore" INTEGER NOT NULL,
    "tier" "OpportunityTier" NOT NULL,
    "weightsSnapshot" JSONB NOT NULL,
    "primarySolutionMatchId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Opportunity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Opportunity_researchReportId_key" ON "Opportunity"("researchReportId");

-- CreateIndex
CREATE INDEX "Opportunity_companyId_idx" ON "Opportunity"("companyId");

-- CreateIndex
CREATE INDEX "Opportunity_leadId_idx" ON "Opportunity"("leadId");

-- CreateIndex
CREATE INDEX "Opportunity_tier_idx" ON "Opportunity"("tier");

-- CreateIndex
CREATE INDEX "Opportunity_totalScore_idx" ON "Opportunity"("totalScore");

-- AddForeignKey
ALTER TABLE "Opportunity" ADD CONSTRAINT "Opportunity_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Opportunity" ADD CONSTRAINT "Opportunity_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Opportunity" ADD CONSTRAINT "Opportunity_researchReportId_fkey" FOREIGN KEY ("researchReportId") REFERENCES "ResearchReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Opportunity" ADD CONSTRAINT "Opportunity_primarySolutionMatchId_fkey" FOREIGN KEY ("primarySolutionMatchId") REFERENCES "SolutionMatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
