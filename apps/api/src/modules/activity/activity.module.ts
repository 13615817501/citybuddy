import { Module } from "@nestjs/common";
import { StorageModule } from "../storage/storage.module";
import { ActivityController } from "./activity.controller";
import { ActivityRepository } from "./activity.repository";
import { ActivityService } from "./activity.service";
import { EmbeddingService } from "./embedding.service";

@Module({
  // StorageModule 提供封面图直传用的 StorageService（签上传地址、派生公开地址）
  imports: [StorageModule],
  controllers: [ActivityController],
  providers: [ActivityService, ActivityRepository, EmbeddingService],
  exports: [ActivityService, ActivityRepository, EmbeddingService],
})
export class ActivityModule {}
