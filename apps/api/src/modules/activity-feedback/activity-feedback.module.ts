import { Module } from "@nestjs/common";
import { ActivityFeedbackController } from "./activity-feedback.controller";
import { ActivityFeedbackRepository } from "./activity-feedback.repository";
import { ActivityFeedbackService } from "./activity-feedback.service";
import { CreditService } from "./credit.service";

@Module({
  controllers: [ActivityFeedbackController],
  providers: [
    ActivityFeedbackService,
    ActivityFeedbackRepository,
    CreditService,
  ],
  // CreditService 被活动详情、个人中心、运营台、检索排序共用 ——
  // 「有效信用分」的口径只有这一处实现，必须导出给它们用。
  exports: [ActivityFeedbackService, ActivityFeedbackRepository, CreditService],
})
export class ActivityFeedbackModule {}
