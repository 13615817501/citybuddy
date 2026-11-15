-- AlterTable
-- ends_at 先带一个临时默认值：表里已有数据，直接加 NOT NULL 且无默认值的列会失败。
ALTER TABLE "activities" ADD COLUMN     "cover_key" VARCHAR(300),
ADD COLUMN     "ends_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- 数据回填：把临时默认值（CURRENT_TIMESTAMP）换成真实的结束时刻。
-- 既有活动的开始时间与时长不会变（没有「编辑活动 / 改期」能力），所以这个值一次算对就够。
UPDATE "activities"
SET "ends_at" = "scheduled_at" + ("duration_minutes" * INTERVAL '1 minute');

-- 去掉临时默认值：默认成「现在」没有意义，它只是迁移期间给存量行的初值。
ALTER TABLE "activities" ALTER COLUMN "ends_at" DROP DEFAULT;

-- CreateIndex
CREATE INDEX "activities_status_ends_at_idx" ON "activities"("status", "ends_at");
