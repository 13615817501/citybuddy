import { Module } from "@nestjs/common";
import { EmergencyContactModule } from "../emergency-contact/emergency-contact.module";
import { AdminController } from "./admin.controller";
import { AdminService } from "./admin.service";

@Module({
  // EmergencyContactModule 提供「按用户查紧急联系人」的能力（平台可见）
  imports: [EmergencyContactModule],
  controllers: [AdminController],
  providers: [AdminService],
})
export class AdminModule {}
