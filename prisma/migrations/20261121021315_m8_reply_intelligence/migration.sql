-- CreateEnum
CREATE TYPE "DraftAction" AS ENUM ('ACCEPTED', 'EDITED', 'REJECTED');

-- AlterEnum
ALTER TYPE "FactMethod" ADD VALUE 'INBOUND_REPLY';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ReplyIntent" ADD VALUE 'BOUNCE';
ALTER TYPE "ReplyIntent" ADD VALUE 'AUTO_REPLY';

-- CreateTable
CREATE TABLE "DraftFeedback" (
    "id" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "intent" "ReplyIntent",
    "action" "DraftAction" NOT NULL,
    "originalBody" TEXT NOT NULL,
    "finalBody" TEXT,
    "reason" TEXT,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DraftFeedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EvalRun" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "model" TEXT,
    "total" INTEGER NOT NULL,
    "metrics" JSONB NOT NULL,
    "passed" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EvalRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DraftFeedback_action_createdAt_idx" ON "DraftFeedback"("action", "createdAt");

-- CreateIndex
CREATE INDEX "DraftFeedback_messageId_idx" ON "DraftFeedback"("messageId");

-- CreateIndex
CREATE INDEX "EvalRun_kind_createdAt_idx" ON "EvalRun"("kind", "createdAt");

-- AddForeignKey
ALTER TABLE "DraftFeedback" ADD CONSTRAINT "DraftFeedback_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "Message"("id") ON DELETE CASCADE ON UPDATE CASCADE;
