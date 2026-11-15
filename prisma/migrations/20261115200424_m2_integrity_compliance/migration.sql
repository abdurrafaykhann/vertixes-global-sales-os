-- CreateEnum
CREATE TYPE "SuppressionReason" AS ENUM ('UNSUBSCRIBED', 'BOUNCED_HARD', 'COMPLAINT', 'MANUAL');

-- CreateEnum
CREATE TYPE "FactStatus" AS ENUM ('VERIFIED', 'UNVERIFIED', 'UNAVAILABLE');

-- CreateEnum
CREATE TYPE "FactMethod" AS ENUM ('USER_ENTERED', 'CSV_IMPORT', 'PROVIDER_DATA', 'WEBSITE_SCRAPE', 'AI_INFERRED');

-- CreateEnum
CREATE TYPE "AiRunStatus" AS ENUM ('SUCCESS', 'FAILED');

-- CreateTable
CREATE TABLE "SuppressionEntry" (
    "id" TEXT NOT NULL,
    "email" TEXT,
    "domain" TEXT,
    "reason" "SuppressionReason" NOT NULL,
    "source" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SuppressionEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FieldProvenance" (
    "id" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "value" TEXT,
    "status" "FactStatus" NOT NULL,
    "method" "FactMethod" NOT NULL,
    "sourceUrl" TEXT,
    "sourceName" TEXT,
    "note" TEXT,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FieldProvenance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiRun" (
    "id" TEXT NOT NULL,
    "task" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT,
    "status" "AiRunStatus" NOT NULL,
    "promptTokens" INTEGER,
    "completionTokens" INTEGER,
    "latencyMs" INTEGER NOT NULL,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SuppressionEntry_email_key" ON "SuppressionEntry"("email");

-- CreateIndex
CREATE UNIQUE INDEX "SuppressionEntry_domain_key" ON "SuppressionEntry"("domain");

-- CreateIndex
CREATE INDEX "SuppressionEntry_createdAt_idx" ON "SuppressionEntry"("createdAt");

-- CreateIndex
CREATE INDEX "FieldProvenance_entityType_entityId_idx" ON "FieldProvenance"("entityType", "entityId");

-- CreateIndex
CREATE UNIQUE INDEX "FieldProvenance_entityType_entityId_field_key" ON "FieldProvenance"("entityType", "entityId", "field");

-- CreateIndex
CREATE INDEX "AiRun_createdAt_idx" ON "AiRun"("createdAt");

-- CreateIndex
CREATE INDEX "AiRun_task_createdAt_idx" ON "AiRun"("task", "createdAt");

-- CreateIndex
CREATE INDEX "AiRun_provider_createdAt_idx" ON "AiRun"("provider", "createdAt");
