import { Module } from "@nestjs/common";
import { StorageModule } from "../storage/storage.module";
import { DiscoveryController } from "./discovery.controller";
import { DiscoveryService } from "./discovery.service";
import { DiscoveryRateLimiter } from "./rate-limit.service";
import { RetrievalService } from "./retrieval/retrieval.service";

@Module({
  // StorageModule 提供封面图公开地址前缀 —— 匹配结果里的封面图地址要现算，
  // 不能用库里写死的镜像（公开地址会随部署变化）。
  imports: [StorageModule],
  controllers: [DiscoveryController],
  providers: [DiscoveryService, RetrievalService, DiscoveryRateLimiter],
  exports: [DiscoveryService],
})
export class DiscoveryModule {}
