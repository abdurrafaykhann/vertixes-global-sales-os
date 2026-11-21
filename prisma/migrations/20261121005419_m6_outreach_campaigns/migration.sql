-- CreateEnum
CREATE TYPE "FollowUpReviewStatus" AS ENUM ('NOT_REQUIRED', 'PENDING_REVIEW', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "OutreachCampaignStatus" AS ENUM ('DRAFT', 'ACTIVE', 'PAUSED', 'COMPLETED');

-- CreateEnum
CREATE TYPE "StepApprovalMode" AS ENUM ('REVIEW_EACH', 'PRE_APPROVED_TEMPLATE');

-- AlterTable
ALTER TABLE "FollowUp" ADD COLUMN     "approvedAt" TIMESTAMP(3),
ADD COLUMN     "approvedById" TEXT,
ADD COLUMN     "campaignId" TEXT,
ADD COLUMN     "claimedAt" TIMESTAMP(3),
ADD COLUMN     "draftedAt" TIMESTAMP(3),
ADD COLUMN     "reviewStatus" "FollowUpReviewStatus" NOT NULL DEFAULT 'NOT_REQUIRED',
ADD COLUMN     "stepId" TEXT;

-- AlterTable
ALTER TABLE "Outreach" ADD COLUMN     "campaignId" TEXT,
ADD COLUMN     "stepIndex" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "OutreachCampaign" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" "OutreachCampaignStatus" NOT NULL DEFAULT 'DRAFT',
    "audience" JSONB NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "sendDays" INTEGER[],
    "windowStartHour" INTEGER NOT NULL DEFAULT 9,
    "windowEndHour" INTEGER NOT NULL DEFAULT 17,
    "dailyCap" INTEGER NOT NULL DEFAULT 20,
    "launchedAt" TIMESTAMP(3),
    "pausedAt" TIMESTAMP(3),
    "pauseReason" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OutreachCampaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SequenceStep" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "stepIndex" INTEGER NOT NULL,
    "dayOffset" INTEGER NOT NULL,
    "approvalMode" "StepApprovalMode" NOT NULL DEFAULT 'REVIEW_EACH',
    "subjectTemplate" TEXT,
    "bodyTemplate" TEXT,
    "templateApprovedHash" TEXT,
    "templateApprovedById" TEXT,
    "templateApprovedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SequenceStep_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OutreachCampaign_status_idx" ON "OutreachCampaign"("status");

-- CreateIndex
CREATE UNIQUE INDEX "SequenceStep_campaignId_stepIndex_key" ON "SequenceStep"("campaignId", "stepIndex");

-- CreateIndex
CREATE INDEX "FollowUp_campaignId_reviewStatus_idx" ON "FollowUp"("campaignId", "reviewStatus");

-- CreateIndex
CREATE INDEX "Outreach_campaignId_idx" ON "Outreach"("campaignId");

-- AddForeignKey
ALTER TABLE "Outreach" ADD CONSTRAINT "Outreach_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "OutreachCampaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "OutreachCampaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SequenceStep" ADD CONSTRAINT "SequenceStep_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "OutreachCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
