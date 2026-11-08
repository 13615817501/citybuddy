-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "vector";

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'BANNED', 'INACTIVE');

-- CreateEnum
CREATE TYPE "ActivityCategory" AS ENUM ('SPORTS', 'FOOD', 'OUTDOOR', 'CULTURE', 'BOARDGAME', 'STUDY', 'OTHER');

-- CreateEnum
CREATE TYPE "ActivityStatus" AS ENUM ('DRAFT', 'OPEN', 'FULL', 'ONGOING', 'COMPLETED', 'CANCELLED', 'OFFLINE');

-- CreateEnum
CREATE TYPE "FeeMode" AS ENUM ('FREE', 'AA', 'FIXED');

-- CreateEnum
CREATE TYPE "EnrollmentStatus" AS ENUM ('PENDING', 'CONFIRMED', 'CANCELLED', 'ATTENDED');

-- CreateEnum
CREATE TYPE "SecretCodeKind" AS ENUM ('OUTFIT', 'ITEM', 'ACTION');

-- CreateEnum
CREATE TYPE "ReportTargetType" AS ENUM ('ACTIVITY', 'USER');

-- CreateEnum
CREATE TYPE "ReportStatus" AS ENUM ('PENDING', 'PROCESSING', 'RESOLVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "SensitiveWordCategory" AS ENUM ('PORN', 'GAMBLE', 'DRUG', 'TRAFFIC', 'OTHER');

-- CreateEnum
CREATE TYPE "MatchEngine" AS ENUM ('AI', 'FALLBACK');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "openid" VARCHAR(64) NOT NULL,
    "phone" VARCHAR(20),
    "nickname" VARCHAR(50) NOT NULL,
    "avatar_url" VARCHAR(500),
    "credit_score" INTEGER NOT NULL DEFAULT 60,
    "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "roles" TEXT[] DEFAULT ARRAY['member']::TEXT[],
    "preference_tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "city" VARCHAR(50),
    "banned_until" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activities" (
    "id" UUID NOT NULL,
    "host_id" UUID NOT NULL,
    "title" VARCHAR(60) NOT NULL,
    "cover_url" VARCHAR(500),
    "description" TEXT NOT NULL,
    "category" "ActivityCategory" NOT NULL,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "city" VARCHAR(50) NOT NULL,
    "district" VARCHAR(50),
    "address" VARCHAR(200),
    "latitude" DECIMAL(10,7) NOT NULL,
    "longitude" DECIMAL(10,7) NOT NULL,
    "scheduled_at" TIMESTAMP(3) NOT NULL,
    "duration_minutes" INTEGER NOT NULL DEFAULT 120,
    "capacity" INTEGER NOT NULL,
    "enrolled_count" INTEGER NOT NULL DEFAULT 0,
    "fee_mode" "FeeMode" NOT NULL DEFAULT 'FREE',
    "fee_cents" INTEGER,
    "status" "ActivityStatus" NOT NULL DEFAULT 'OPEN',
    "is_official" BOOLEAN NOT NULL DEFAULT false,
    "ai_summary" VARCHAR(500),
    "offline_reason" VARCHAR(200),
    "cancel_reason" VARCHAR(200),
    "embedding" vector(1024),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "enrollments" (
    "id" UUID NOT NULL,
    "activity_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "status" "EnrollmentStatus" NOT NULL DEFAULT 'PENDING',
    "emergency_contact_name" VARCHAR(30) NOT NULL,
    "emergency_contact_phone" VARCHAR(200) NOT NULL,
    "agreement_accepted_at" TIMESTAMP(3) NOT NULL,
    "secret_code" VARCHAR(30),
    "secret_code_kind" "SecretCodeKind",
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "enrollments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reports" (
    "id" UUID NOT NULL,
    "reporter_id" UUID NOT NULL,
    "target_type" "ReportTargetType" NOT NULL,
    "target_id" UUID NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "status" "ReportStatus" NOT NULL DEFAULT 'PENDING',
    "resolution" VARCHAR(500),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sensitive_words" (
    "id" UUID NOT NULL,
    "word" VARCHAR(50) NOT NULL,
    "category" "SensitiveWordCategory" NOT NULL DEFAULT 'OTHER',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sensitive_words_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "match_logs" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "query" VARCHAR(500) NOT NULL,
    "intent" JSONB NOT NULL DEFAULT '{}',
    "recalls" JSONB NOT NULL DEFAULT '{}',
    "engine" "MatchEngine" NOT NULL DEFAULT 'AI',
    "degraded" BOOLEAN NOT NULL DEFAULT false,
    "latency_ms" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "match_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_openid_key" ON "users"("openid");

-- CreateIndex
CREATE UNIQUE INDEX "users_phone_key" ON "users"("phone");

-- CreateIndex
CREATE INDEX "users_status_idx" ON "users"("status");

-- CreateIndex
CREATE INDEX "activities_status_scheduled_at_idx" ON "activities"("status", "scheduled_at");

-- CreateIndex
CREATE INDEX "activities_city_category_idx" ON "activities"("city", "category");

-- CreateIndex
CREATE INDEX "activities_host_id_idx" ON "activities"("host_id");

-- CreateIndex
CREATE INDEX "enrollments_user_id_idx" ON "enrollments"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "enrollments_activity_id_user_id_key" ON "enrollments"("activity_id", "user_id");

-- CreateIndex
CREATE INDEX "reports_status_idx" ON "reports"("status");

-- CreateIndex
CREATE INDEX "reports_target_type_target_id_idx" ON "reports"("target_type", "target_id");

-- CreateIndex
CREATE UNIQUE INDEX "sensitive_words_word_key" ON "sensitive_words"("word");

-- CreateIndex
CREATE INDEX "match_logs_created_at_idx" ON "match_logs"("created_at");

-- CreateIndex
CREATE INDEX "match_logs_user_id_idx" ON "match_logs"("user_id");

-- AddForeignKey
ALTER TABLE "activities" ADD CONSTRAINT "activities_host_id_fkey" FOREIGN KEY ("host_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_activity_id_fkey" FOREIGN KEY ("activity_id") REFERENCES "activities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_reporter_id_fkey" FOREIGN KEY ("reporter_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_target_id_fkey" FOREIGN KEY ("target_id") REFERENCES "activities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_logs" ADD CONSTRAINT "match_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
