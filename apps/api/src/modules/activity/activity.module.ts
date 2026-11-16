import { Module } from "@nestjs/common";
import { AiModule } from "../../common/ai/ai.module";
import { ModerationModule } from "../moderation/moderation.module";
import { StorageModule } from "../storage/storage.module";
import { ActivityController } from "./activity.controller";
import { ActivityRepository } from "./activity.repository";
import { ActivityService } from "./activity.service";
import { EmbeddingService } from "./embedding.service";

@Module({
  // StorageModule 提供封面图直传用的 StorageService（签上传地址、派生公开地址）
  // ModerationModule 提供发局前的合规判定（文本 + 封面图）
  // AiModule 提供 AI 服务客户端（帮写文案）
  imports: [StorageModule, ModerationModule, AiModule],
  controllers: [ActivityController],
  providers: [ActivityService, ActivityRepository, EmbeddingService],
  exports: [ActivityService, ActivityRepository, EmbeddingService],
})
export class ActivityModule {}
