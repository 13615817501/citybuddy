import { Module } from "@nestjs/common";
import { ActivityController } from "./activity.controller";
import { ActivityRepository } from "./activity.repository";
import { ActivityService } from "./activity.service";
import { EmbeddingService } from "./embedding.service";

@Module({
  controllers: [ActivityController],
  providers: [ActivityService, ActivityRepository, EmbeddingService],
  exports: [ActivityService, ActivityRepository, EmbeddingService],
})
export class ActivityModule {}
