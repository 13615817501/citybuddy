/*
  Warnings:

  - You are about to drop the column `secret_code` on the `enrollments` table. All the data in the column will be lost.
  - You are about to drop the column `secret_code_kind` on the `enrollments` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "activities" ADD COLUMN     "meeting_feature" VARCHAR(200);

-- AlterTable
ALTER TABLE "enrollments" DROP COLUMN "secret_code",
DROP COLUMN "secret_code_kind";

-- DropEnum
DROP TYPE "SecretCodeKind";
