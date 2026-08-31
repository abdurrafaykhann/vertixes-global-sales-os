-- CreateEnum
CREATE TYPE "RelevanceLevel" AS ENUM ('HIGH', 'MEDIUM', 'LOW');

-- CreateEnum
CREATE TYPE "OutreachAngle" AS ENUM ('OPPORTUNITY', 'PROBLEM', 'INSIGHT');

-- CreateEnum
CREATE TYPE "OutreachFramework" AS ENUM ('OBSERVATION', 'QUESTION', 'AI_RETROFIT', 'WEBSITE_DIGITAL', 'HIRING_SIGNAL');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ReplyIntent" ADD VALUE 'REFERRAL';
ALTER TYPE "ReplyIntent" ADD VALUE 'OUT_OF_OFFICE';

-- AlterTable
ALTER TABLE "Outreach" ADD COLUMN     "angle" "OutreachAngle",
ADD COLUMN     "framework" "OutreachFramework",
ADD COLUMN     "subjectCandidates" JSONB;

-- CreateTable
CREATE TABLE "OutreachStrategy" (
    "id" TEXT NOT NULL,
    "outreachId" TEXT NOT NULL,
    "signal" TEXT NOT NULL,
    "evidenceStatement" TEXT NOT NULL,
    "evidenceSourceUrl" TEXT,
    "opportunitySummary" TEXT NOT NULL,
    "vertixesSolution" TEXT NOT NULL,
    "decisionMakerRelevance" "RelevanceLevel" NOT NULL,
    "outreachAngle" TEXT NOT NULL,
    "cta" TEXT NOT NULL,
    "confidence" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OutreachStrategy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutreachVariant" (
    "id" TEXT NOT NULL,
    "outreachId" TEXT NOT NULL,
    "angle" "OutreachAngle" NOT NULL,
    "framework" "OutreachFramework" NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "scoreReasoning" TEXT NOT NULL,
    "selected" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OutreachVariant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutreachQualityCheck" (
    "id" TEXT NOT NULL,
    "outreachId" TEXT NOT NULL,
    "passed" BOOLEAN NOT NULL,
    "dimensions" JSONB NOT NULL,
    "reasons" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OutreachQualityCheck_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OutreachStrategy_outreachId_key" ON "OutreachStrategy"("outreachId");

-- CreateIndex
CREATE INDEX "OutreachVariant_outreachId_idx" ON "OutreachVariant"("outreachId");

-- CreateIndex
CREATE UNIQUE INDEX "OutreachQualityCheck_outreachId_key" ON "OutreachQualityCheck"("outreachId");

-- AddForeignKey
ALTER TABLE "OutreachStrategy" ADD CONSTRAINT "OutreachStrategy_outreachId_fkey" FOREIGN KEY ("outreachId") REFERENCES "Outreach"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutreachVariant" ADD CONSTRAINT "OutreachVariant_outreachId_fkey" FOREIGN KEY ("outreachId") REFERENCES "Outreach"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutreachQualityCheck" ADD CONSTRAINT "OutreachQualityCheck_outreachId_fkey" FOREIGN KEY ("outreachId") REFERENCES "Outreach"("id") ON DELETE CASCADE ON UPDATE CASCADE;
