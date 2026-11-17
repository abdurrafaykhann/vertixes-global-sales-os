-- AlterTable
ALTER TABLE "BackgroundJob" ADD COLUMN     "leaseUntil" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "WorkflowRun" ADD COLUMN     "leaseUntil" TIMESTAMP(3);
