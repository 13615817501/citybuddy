import { Module } from "@nestjs/common";
import { DiscoveryController } from "./discovery.controller";
import { DiscoveryService } from "./discovery.service";
import { RetrievalService } from "./retrieval/retrieval.service";

@Module({
  controllers: [DiscoveryController],
  providers: [DiscoveryService, RetrievalService],
  exports: [DiscoveryService],
})
export class DiscoveryModule {}
