import { Module } from "@nestjs/common";
import { EmergencyContactModule } from "../emergency-contact/emergency-contact.module";
import { StorageModule } from "../storage/storage.module";
import { EnrollmentController } from "./enrollment.controller";
import { EnrollmentRepository } from "./enrollment.repository";
import { EnrollmentService } from "./enrollment.service";

@Module({
  // EmergencyContactModule 提供「紧急联系人加密」与「账号级记录的可见性规则」
  // StorageModule 提供「CSV 上传 S3」
  imports: [EmergencyContactModule, StorageModule],
  controllers: [EnrollmentController],
  providers: [EnrollmentService, EnrollmentRepository],
  exports: [EnrollmentService],
})
export class EnrollmentModule {}
