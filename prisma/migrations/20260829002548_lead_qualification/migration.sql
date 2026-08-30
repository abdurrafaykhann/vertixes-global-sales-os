-- CreateEnum
CREATE TYPE "ContactSeniority" AS ENUM ('DECISION_MAKER', 'TEAM_MEMBER', 'UNKNOWN');

-- AlterEnum
ALTER TYPE "ActivityType" ADD VALUE 'LEAD_QUALIFIED';

-- AlterTable
ALTER TABLE "Contact" ADD COLUMN     "seniority" "ContactSeniority" NOT NULL DEFAULT 'UNKNOWN',
ADD COLUMN     "seniorityReasoning" TEXT;
