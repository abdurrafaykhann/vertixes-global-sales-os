-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "scoreBreakdown" JSONB,
ADD COLUMN     "scoredAt" TIMESTAMP(3);
