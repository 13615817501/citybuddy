import { Module } from "@nestjs/common";
import { AiModule } from "../../common/ai/ai.module";
import { StorageModule } from "../storage/storage.module";
import { ModerationService } from "./moderation.service";

/**
 * 合规判定模块。
 *
 * 依赖 `AiModule`（语义判定）与 `StorageModule`（封面图读回）。
 */
@Module({
  imports: [AiModule, StorageModule],
  providers: [ModerationService],
  exports: [ModerationService],
})
export class ModerationModule {}
