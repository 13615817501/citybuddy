-- AlterTable
ALTER TABLE "users" ADD COLUMN     "account" VARCHAR(120),
ADD COLUMN     "password_hash" VARCHAR(200);

-- CreateIndex
CREATE UNIQUE INDEX "users_account_key" ON "users"("account");

