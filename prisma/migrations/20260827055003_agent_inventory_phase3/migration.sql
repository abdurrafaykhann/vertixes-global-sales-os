-- CreateEnum
CREATE TYPE "AgentStatus" AS ENUM ('ACTIVE', 'DRAFT', 'ARCHIVED');

-- CreateTable
CREATE TABLE "Agent" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "capabilities" TEXT[],
    "problemsSolved" TEXT[],
    "industries" TEXT[],
    "integrations" TEXT[],
    "inputRequirements" TEXT,
    "output" TEXT,
    "deploymentRequirements" TEXT,
    "estImplementationDays" INTEGER,
    "setupPrice" INTEGER,
    "monthlyPrice" INTEGER,
    "status" "AgentStatus" NOT NULL DEFAULT 'DRAFT',
    "demoUrl" TEXT,
    "documentationUrl" TEXT,
    "n8nWorkflowId" TEXT,
    "tags" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Agent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CaseStudy" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "clientName" TEXT NOT NULL,
    "industry" TEXT NOT NULL,
    "problem" TEXT NOT NULL,
    "solution" TEXT NOT NULL,
    "implementation" TEXT,
    "results" TEXT NOT NULL,
    "metrics" JSONB,
    "technologies" TEXT[],
    "approvedClaims" TEXT[],
    "mediaUrls" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CaseStudy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentCaseStudy" (
    "agentId" TEXT NOT NULL,
    "caseStudyId" TEXT NOT NULL,

    CONSTRAINT "AgentCaseStudy_pkey" PRIMARY KEY ("agentId","caseStudyId")
);

-- CreateIndex
CREATE UNIQUE INDEX "Agent_slug_key" ON "Agent"("slug");

-- CreateIndex
CREATE INDEX "Agent_status_idx" ON "Agent"("status");

-- AddForeignKey
ALTER TABLE "AgentCaseStudy" ADD CONSTRAINT "AgentCaseStudy_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "Agent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentCaseStudy" ADD CONSTRAINT "AgentCaseStudy_caseStudyId_fkey" FOREIGN KEY ("caseStudyId") REFERENCES "CaseStudy"("id") ON DELETE CASCADE ON UPDATE CASCADE;
