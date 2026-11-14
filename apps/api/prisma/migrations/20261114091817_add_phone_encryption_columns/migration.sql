-- DropIndex
DROP INDEX "users_phone_key";

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "home_city_code" VARCHAR(12),
ADD COLUMN     "home_district_code" VARCHAR(12),
ADD COLUMN     "phone_hash" VARCHAR(64),
ALTER COLUMN "phone" SET DATA TYPE VARCHAR(200);
