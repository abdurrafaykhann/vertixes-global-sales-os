-- CreateEnum
CREATE TYPE "MailKind" AS ENUM ('HUMAN', 'BOUNCE', 'AUTO_REPLY');

-- CreateEnum
CREATE TYPE "MailStatus" AS ENUM ('MATCHED', 'UNMATCHED', 'IGNORED');

-- AlterTable
ALTER TABLE "FollowUp" ADD COLUMN     "sentMessageId" TEXT;

-- AlterTable
ALTER TABLE "Outreach" ADD COLUMN     "bounceReason" TEXT,
ADD COLUMN     "bouncedAt" TIMESTAMP(3),
ADD COLUMN     "sentMessageId" TEXT;

-- CreateTable
CREATE TABLE "MailAccountSyncState" (
    "id" TEXT NOT NULL,
    "accountKey" TEXT NOT NULL,
    "mailbox" TEXT NOT NULL DEFAULT 'INBOX',
    "uidValidity" TEXT,
    "lastUid" INTEGER NOT NULL DEFAULT 0,
    "lastPolledAt" TIMESTAMP(3),
    "lastError" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MailAccountSyncState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MailThread" (
    "id" TEXT NOT NULL,
    "rootMessageId" TEXT NOT NULL,
    "subject" TEXT,
    "outreachId" TEXT,
    "lastMessageAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MailThread_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MailMessage" (
    "id" TEXT NOT NULL,
    "accountKey" TEXT NOT NULL,
    "uid" INTEGER,
    "messageId" TEXT NOT NULL,
    "rawMessageId" TEXT,
    "inReplyTo" TEXT,
    "references" TEXT[],
    "fromEmail" TEXT,
    "fromName" TEXT,
    "toEmails" TEXT[],
    "subject" TEXT,
    "bodyText" TEXT NOT NULL DEFAULT '',
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "headers" JSONB,
    "kind" "MailKind" NOT NULL DEFAULT 'HUMAN',
    "bounceRecipient" TEXT,
    "bounceStatus" TEXT,
    "bouncePermanent" BOOLEAN,
    "status" "MailStatus" NOT NULL DEFAULT 'UNMATCHED',
    "matchedBy" TEXT,
    "threadId" TEXT,
    "outreachId" TEXT,
    "attributedById" TEXT,
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MailMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MailAccountSyncState_accountKey_mailbox_key" ON "MailAccountSyncState"("accountKey", "mailbox");

-- CreateIndex
CREATE UNIQUE INDEX "MailThread_rootMessageId_key" ON "MailThread"("rootMessageId");

-- CreateIndex
CREATE INDEX "MailThread_outreachId_idx" ON "MailThread"("outreachId");

-- CreateIndex
CREATE INDEX "MailMessage_status_receivedAt_idx" ON "MailMessage"("status", "receivedAt");

-- CreateIndex
CREATE INDEX "MailMessage_kind_idx" ON "MailMessage"("kind");

-- CreateIndex
CREATE INDEX "MailMessage_threadId_idx" ON "MailMessage"("threadId");

-- CreateIndex
CREATE INDEX "MailMessage_outreachId_idx" ON "MailMessage"("outreachId");

-- CreateIndex
CREATE INDEX "MailMessage_processedAt_idx" ON "MailMessage"("processedAt");

-- CreateIndex
CREATE UNIQUE INDEX "MailMessage_accountKey_messageId_key" ON "MailMessage"("accountKey", "messageId");

-- CreateIndex
CREATE INDEX "FollowUp_sentMessageId_idx" ON "FollowUp"("sentMessageId");

-- CreateIndex
CREATE INDEX "Outreach_sentMessageId_idx" ON "Outreach"("sentMessageId");

-- AddForeignKey
ALTER TABLE "MailMessage" ADD CONSTRAINT "MailMessage_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "MailThread"("id") ON DELETE SET NULL ON UPDATE CASCADE;
