-- CreateEnum
CREATE TYPE "WebsiteOpportunityTier" AS ENUM ('NONE', 'LOW', 'MEDIUM', 'HIGH');

-- CreateEnum
CREATE TYPE "WebsiteConceptStatus" AS ENUM ('GENERATING', 'READY', 'FAILED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ActivityType" ADD VALUE 'WEBSITE_CONCEPT_GENERATED';
ALTER TYPE "ActivityType" ADD VALUE 'WEBSITE_CONCEPT_FAILED';

-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "websiteOpportunityTier" "WebsiteOpportunityTier" NOT NULL DEFAULT 'NONE';

-- CreateTable
CREATE TABLE "WebsiteConcept" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "leadId" TEXT,
    "researchReportId" TEXT,
    "status" "WebsiteConceptStatus" NOT NULL DEFAULT 'GENERATING',
    "previewToken" TEXT NOT NULL,
    "headline" TEXT,
    "subheadline" TEXT,
    "redesignPitch" TEXT,
    "sections" JSONB,
    "styleDirection" TEXT,
    "colorPalette" JSONB,
    "groundedFacts" TEXT[],
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WebsiteConcept_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WebsiteConcept_previewToken_key" ON "WebsiteConcept"("previewToken");

-- CreateIndex
CREATE INDEX "WebsiteConcept_companyId_createdAt_idx" ON "WebsiteConcept"("companyId", "createdAt");

-- CreateIndex
CREATE INDEX "WebsiteConcept_leadId_idx" ON "WebsiteConcept"("leadId");

-- AddForeignKey
ALTER TABLE "WebsiteConcept" ADD CONSTRAINT "WebsiteConcept_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebsiteConcept" ADD CONSTRAINT "WebsiteConcept_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebsiteConcept" ADD CONSTRAINT "WebsiteConcept_researchReportId_fkey" FOREIGN KEY ("researchReportId") REFERENCES "ResearchReport"("id") ON DELETE SET NULL ON UPDATE CASCADE;
