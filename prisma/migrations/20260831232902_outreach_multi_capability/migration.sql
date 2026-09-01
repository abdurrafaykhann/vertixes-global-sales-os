-- AlterTable
ALTER TABLE "OutreachStrategy" ADD COLUMN     "additionalCapabilities" TEXT[] DEFAULT ARRAY[]::TEXT[];
