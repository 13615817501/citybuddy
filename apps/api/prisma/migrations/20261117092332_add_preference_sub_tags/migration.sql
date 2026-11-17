-- AlterTable
ALTER TABLE "users" ADD COLUMN     "preference_sub_tags" TEXT[] DEFAULT ARRAY[]::TEXT[];
