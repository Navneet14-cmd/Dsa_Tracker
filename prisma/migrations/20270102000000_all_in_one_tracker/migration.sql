-- Additive: new tables/columns, and existing NOT NULLs relaxed so synced solves can
-- leave details empty. No existing data is changed or removed.
-- CreateEnum
CREATE TYPE "SolveSource" AS ENUM ('MANUAL', 'LEETCODE', 'GITHUB_REPO', 'LIST', 'PAST', 'COMMIT45');

-- AlterTable
ALTER TABLE "Problem" ADD COLUMN     "catalogProblemId" TEXT,
ADD COLUMN     "source" "SolveSource" NOT NULL DEFAULT 'MANUAL',
ALTER COLUMN "leetcodeNumber" DROP NOT NULL,
ALTER COLUMN "difficulty" DROP NOT NULL,
ALTER COLUMN "timeTakenMins" DROP NOT NULL,
ALTER COLUMN "dateSolved" DROP NOT NULL,
ALTER COLUMN "solvedAlone" DROP NOT NULL,
ALTER COLUMN "confidence" DROP NOT NULL;

-- AlterTable
ALTER TABLE "ProblemAttempt" ADD COLUMN     "source" "SolveSource" NOT NULL DEFAULT 'MANUAL',
ALTER COLUMN "timeTakenMins" DROP NOT NULL,
ALTER COLUMN "solvedAlone" DROP NOT NULL,
ALTER COLUMN "confidence" DROP NOT NULL;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "githubUsername" TEXT,
ADD COLUMN     "leetcodeUsername" TEXT,
ADD COLUMN     "timeZone" TEXT NOT NULL DEFAULT 'Asia/Kolkata';

-- CreateTable
CREATE TABLE "CatalogProblem" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "difficulty" "Difficulty",
    "leetcodeNumber" INTEGER,
    "leetcodeSlug" TEXT,
    "neetcodeSlug" TEXT,
    "tufSlug" TEXT,
    "isPremium" BOOLEAN NOT NULL DEFAULT false,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CatalogProblem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProblemList" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "source" TEXT,

    CONSTRAINT "ProblemList_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProblemListItem" (
    "id" TEXT NOT NULL,
    "listId" TEXT NOT NULL,
    "catalogProblemId" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "topicOrder" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "ProblemListItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SolveEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "source" "SolveSource" NOT NULL,
    "externalId" TEXT NOT NULL,
    "problemId" TEXT,
    "attemptId" TEXT,
    "solvedAt" TIMESTAMP(3),
    "created" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SolveEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SyncState" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "data" JSONB,
    "lastAttemptAt" TIMESTAMP(3),
    "lastSuccessAt" TIMESTAMP(3),
    "lastError" TEXT,

    CONSTRAINT "SyncState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SolutionRepo" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "kind" TEXT,
    "lastCommitSha" TEXT,
    "solvesFound" INTEGER NOT NULL DEFAULT 0,
    "lastSyncedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SolutionRepo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChallengeProblem" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "challenge" TEXT NOT NULL DEFAULT 'commit45',
    "day" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "url" TEXT,
    "catalogProblemId" TEXT,
    "solvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChallengeProblem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CatalogProblem_leetcodeNumber_key" ON "CatalogProblem"("leetcodeNumber");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogProblem_leetcodeSlug_key" ON "CatalogProblem"("leetcodeSlug");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogProblem_neetcodeSlug_key" ON "CatalogProblem"("neetcodeSlug");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogProblem_tufSlug_key" ON "CatalogProblem"("tufSlug");

-- CreateIndex
CREATE UNIQUE INDEX "ProblemList_slug_key" ON "ProblemList"("slug");

-- CreateIndex
CREATE INDEX "ProblemListItem_listId_position_idx" ON "ProblemListItem"("listId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "ProblemListItem_listId_catalogProblemId_key" ON "ProblemListItem"("listId", "catalogProblemId");

-- CreateIndex
CREATE INDEX "SolveEvent_problemId_idx" ON "SolveEvent"("problemId");

-- CreateIndex
CREATE UNIQUE INDEX "SolveEvent_userId_source_externalId_key" ON "SolveEvent"("userId", "source", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "SyncState_userId_source_key" ON "SyncState"("userId", "source");

-- CreateIndex
CREATE UNIQUE INDEX "SolutionRepo_userId_fullName_key" ON "SolutionRepo"("userId", "fullName");

-- CreateIndex
CREATE INDEX "ChallengeProblem_userId_challenge_day_idx" ON "ChallengeProblem"("userId", "challenge", "day");

-- CreateIndex
CREATE INDEX "Problem_userId_catalogProblemId_idx" ON "Problem"("userId", "catalogProblemId");

-- AddForeignKey
ALTER TABLE "ProblemListItem" ADD CONSTRAINT "ProblemListItem_listId_fkey" FOREIGN KEY ("listId") REFERENCES "ProblemList"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProblemListItem" ADD CONSTRAINT "ProblemListItem_catalogProblemId_fkey" FOREIGN KEY ("catalogProblemId") REFERENCES "CatalogProblem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Problem" ADD CONSTRAINT "Problem_catalogProblemId_fkey" FOREIGN KEY ("catalogProblemId") REFERENCES "CatalogProblem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SolveEvent" ADD CONSTRAINT "SolveEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SolveEvent" ADD CONSTRAINT "SolveEvent_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SolveEvent" ADD CONSTRAINT "SolveEvent_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "ProblemAttempt"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SyncState" ADD CONSTRAINT "SyncState_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SolutionRepo" ADD CONSTRAINT "SolutionRepo_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChallengeProblem" ADD CONSTRAINT "ChallengeProblem_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChallengeProblem" ADD CONSTRAINT "ChallengeProblem_catalogProblemId_fkey" FOREIGN KEY ("catalogProblemId") REFERENCES "CatalogProblem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

