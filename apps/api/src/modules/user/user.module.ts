import { Module } from "@nestjs/common";
import { ActivityFeedbackModule } from "../activity-feedback/activity-feedback.module";
import { UserController } from "./user.controller";
import { UserService } from "./user.service";

@Module({
  // 评价汇总与有效信用分都来自 activity-feedback 能力域 ——
  // 这里只组装，不重新实现一遍口径。
  imports: [ActivityFeedbackModule],
  controllers: [UserController],
  providers: [UserService],
})
export class UserModule {}
