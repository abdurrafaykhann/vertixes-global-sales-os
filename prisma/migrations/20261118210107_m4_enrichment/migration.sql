-- CreateEnum
CREATE TYPE "EmailMxStatus" AS ENUM ('UNCHECKED', 'MX_FOUND', 'NO_MX', 'INVALID_SYNTAX');

-- AlterEnum
ALTER TYPE "BackgroundJobKind" ADD VALUE 'ENRICH';

-- AlterTable
ALTER TABLE "Contact" ADD COLUMN     "emailCheckedAt" TIMESTAMP(3),
ADD COLUMN     "emailMxStatus" "EmailMxStatus" NOT NULL DEFAULT 'UNCHECKED',
ADD COLUMN     "isRoleAccount" BOOLEAN NOT NULL DEFAULT false;
