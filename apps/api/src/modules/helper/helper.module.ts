import { Module } from '@nestjs/common';
import { HelperController } from './helper.controller';
import { HelperRepository } from './helper.repository';
import { HelperService } from './helper.service';

@Module({
  controllers: [HelperController],
  providers: [HelperService, HelperRepository],
  exports: [HelperService],
})
export class HelperModule {}
