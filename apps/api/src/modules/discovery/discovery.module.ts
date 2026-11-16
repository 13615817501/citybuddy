import { Module } from "@nestjs/common";
import { AiModule } from "../../common/ai/ai.module";
import { StorageModule } from "../storage/storage.module";
import { DiscoveryController } from "./discovery.controller";
import { DiscoveryService } from "./discovery.service";
import { DiscoveryRateLimiter } from "./rate-limit.service";
import { RetrievalService } from "./retrieval/retrieval.service";

@Module({
  // StorageModule 提供封面图公开地址前缀 —— 匹配结果里的封面图地址要现算，
  // 不能用库里写死的镜像（公开地址会随部署变化）。
  // AiModule 提供 AI 服务客户端（意图 / 向量 / 理由共用一份超时与错误转译）。
  imports: [StorageModule, AiModule],
  controllers: [DiscoveryController],
  providers: [DiscoveryService, RetrievalService, DiscoveryRateLimiter],
  exports: [DiscoveryService],
})
export class DiscoveryModule {}
