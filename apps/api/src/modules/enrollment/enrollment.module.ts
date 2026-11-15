import { Module } from "@nestjs/common";
import { EmergencyContactModule } from "../emergency-contact/emergency-contact.module";
import { EnrollmentController } from "./enrollment.controller";
import { EnrollmentRepository } from "./enrollment.repository";
import { EnrollmentService } from "./enrollment.service";

@Module({
  // EmergencyContactModule 提供「紧急联系人加密」与「账号级记录的可见性规则」
  imports: [EmergencyContactModule],
  controllers: [EnrollmentController],
  providers: [EnrollmentService, EnrollmentRepository],
  exports: [EnrollmentService],
})
export class EnrollmentModule {}
