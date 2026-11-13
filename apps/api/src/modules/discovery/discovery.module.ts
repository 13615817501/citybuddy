import { Module } from "@nestjs/common";
import { DiscoveryController } from "./discovery.controller";
import { DiscoveryService } from "./discovery.service";
import { DiscoveryRateLimiter } from "./rate-limit.service";
import { RetrievalService } from "./retrieval/retrieval.service";

@Module({
  controllers: [DiscoveryController],
  providers: [DiscoveryService, RetrievalService, DiscoveryRateLimiter],
  exports: [DiscoveryService],
})
export class DiscoveryModule {}
