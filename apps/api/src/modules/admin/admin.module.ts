import { Module } from "@nestjs/common";
import { ActivityFeedbackModule } from "../activity-feedback/activity-feedback.module";
import { EmergencyContactModule } from "../emergency-contact/emergency-contact.module";
import { AdminController } from "./admin.controller";
import { AdminService } from "./admin.service";

@Module({
  // EmergencyContactModule 提供「按用户查紧急联系人」的能力（平台可见）
  // ActivityFeedbackModule 提供信用分的计算与有效值判定（人工纠偏落调整记录）
  imports: [EmergencyContactModule, ActivityFeedbackModule],
  controllers: [AdminController],
  providers: [AdminService],
})
export class AdminModule {}
