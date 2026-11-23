-- DropForeignKey
ALTER TABLE "reports" DROP CONSTRAINT "reports_target_id_fkey";

-- AlterTable
ALTER TABLE "activities" ADD COLUMN     "host_contact_phone" VARCHAR(200),
ALTER COLUMN "latitude" DROP NOT NULL,
ALTER COLUMN "longitude" DROP NOT NULL;

-- AlterTable
ALTER TABLE "reports" ADD COLUMN     "target_activity_id" UUID,
ADD COLUMN     "target_user_id" UUID;

-- CreateTable
CREATE TABLE "cover_uploads" (
    "id" UUID NOT NULL,
    "cover_key" VARCHAR(300) NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cover_uploads_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cover_uploads_cover_key_key" ON "cover_uploads"("cover_key");

-- CreateIndex
CREATE INDEX "cover_uploads_user_id_idx" ON "cover_uploads"("user_id");

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_target_activity_id_fkey" FOREIGN KEY ("target_activity_id") REFERENCES "activities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_target_user_id_fkey" FOREIGN KEY ("target_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cover_uploads" ADD CONSTRAINT "cover_uploads_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
