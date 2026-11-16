import { Module } from "@nestjs/common";
import { AiServiceClient } from "./ai-service.client";

/** AI 微服务客户端 —— 找局、合规判定、帮写共用。 */
@Module({
  providers: [AiServiceClient],
  exports: [AiServiceClient],
})
export class AiModule {}
