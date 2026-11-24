import { Module } from "@nestjs/common";
import { AiModule } from "../../common/ai/ai.module";
import { StorageModule } from "../storage/storage.module";
import { ModerationService } from "./moderation.service";
import { SensitiveWordLibraryService } from "./sensitive-word-library.service";

/**
 * 合规判定模块。
 *
 * 依赖 `AiModule`（语义判定）与 `StorageModule`（封面图读回）。
 *
 * `SensitiveWordLibraryService` 也导出 —— `admin` 模块新增/停用敏感词后
 * 要**主动清缓存**，让「停用立刻生效」。
 */
@Module({
  imports: [AiModule, StorageModule],
  providers: [ModerationService, SensitiveWordLibraryService],
  exports: [ModerationService, SensitiveWordLibraryService],
})
export class ModerationModule {}
