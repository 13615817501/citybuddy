-- AlterTable
ALTER TABLE "enrollments" ALTER COLUMN "emergency_contact_name" SET DATA TYPE VARCHAR(200);

-- CreateTable
CREATE TABLE "user_emergency_contacts" (
    "user_id" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "phone" VARCHAR(200) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_emergency_contacts_pkey" PRIMARY KEY ("user_id")
);

-- AddForeignKey
ALTER TABLE "user_emergency_contacts" ADD CONSTRAINT "user_emergency_contacts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
