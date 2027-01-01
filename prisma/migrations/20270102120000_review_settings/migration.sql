-- CreateEnum
CREATE TYPE "SyncedReviews" AS ENUM ('ALL', 'MEDIUM_HARD', 'NONE');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "dailyReviewLimit" INTEGER NOT NULL DEFAULT 5,
ADD COLUMN     "syncedReviews" "SyncedReviews" NOT NULL DEFAULT 'MEDIUM_HARD';

