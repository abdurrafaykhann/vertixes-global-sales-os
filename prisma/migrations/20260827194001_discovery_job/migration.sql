-- CreateEnum
CREATE TYPE "DiscoveryJobStatus" AS ENUM ('RUNNING', 'DISCOVERY_STARTED', 'SEARCHING', 'COLLECTING_RESULTS', 'CLEANING_DATA', 'VALIDATING', 'SENDING_RESULTS', 'COMPLETED', 'PARTIAL', 'FAILED');

-- CreateTable
CREATE TABLE "DiscoveryJob" (
    "id" TEXT NOT NULL,
    "externalJobId" TEXT NOT NULL,
    "campaignId" TEXT,
    "status" "DiscoveryJobStatus" NOT NULL DEFAULT 'RUNNING',
    "stage" TEXT,
    "sourceProvider" TEXT,
    "target" JSONB,
    "statistics" JSONB,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DiscoveryJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DiscoveryJob_externalJobId_key" ON "DiscoveryJob"("externalJobId");

-- CreateIndex
CREATE INDEX "DiscoveryJob_status_idx" ON "DiscoveryJob"("status");

-- AddForeignKey
ALTER TABLE "DiscoveryJob" ADD CONSTRAINT "DiscoveryJob_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;
