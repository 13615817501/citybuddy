import { Module } from "@nestjs/common";
import { ActivityFeedbackModule } from "../activity-feedback/activity-feedback.module";
import { ActivityModule } from "../activity/activity.module";
import { EmergencyContactModule } from "../emergency-contact/emergency-contact.module";
import { ModerationModule } from "../moderation/moderation.module";
import { DiscoveryModule } from "../discovery/discovery.module";
import { AiModule } from "../../common/ai/ai.module";
import { AdminController } from "./admin.controller";
import { AdminService } from "./admin.service";

@Module({
  // EmergencyContactModule 提供「按用户查紧急联系人」的能力（平台可见）
  // ActivityFeedbackModule 提供信用分的计算与有效值判定（人工纠偏落调整记录）
  // ModerationModule 提供敏感词库的读取与**主动失效**（新增/停用后立刻生效）
  // ActivityModule 提供发布链路（0007c：官方活动**复用** C 端的校验 / 合规 /
  //   封面直传 / AI 帮写，刻意不在 AdminService 里另写一份）
  // DiscoveryModule 提供匹配链路（0010a：调试台试跑**复用** C 端的同一个 `match()`，
  //   只是不写日志、不占限流、不带用户上下文）
  // AiModule 提供 AI 服务客户端（0010a：调试台的「AI 服务未连接」警告条
  //   要**真实探测** `/health`，不能靠猜）
  imports: [
    EmergencyContactModule,
    ActivityFeedbackModule,
    ModerationModule,
    ActivityModule,
    DiscoveryModule,
    AiModule,
  ],
  controllers: [AdminController],
  providers: [AdminService],
})
export class AdminModule {}
