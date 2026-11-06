import { Test } from "@nestjs/testing";
import { BadRequestException } from "@nestjs/common";
import { ActivityService } from "../src/modules/activity/activity.service";
import { ActivityRepository } from "../src/modules/activity/activity.repository";

describe("ActivityService", () => {
  let service: ActivityService;

  const repository = {
    search: jest.fn(),
    findById: jest.fn(),
    findMany: jest.fn(),
  } as unknown as ActivityRepository;

  beforeEach(async () => {
    jest.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        ActivityService,
        { provide: ActivityRepository, useValue: repository },
      ],
    }).compile();

    service = moduleRef.get(ActivityService);
  });

  it("开始时间早于当前时间时应拒绝发布", async () => {
    await expect(
      service.create("host-1", {
        title: "过期活动",
        category: "sports" as never,
        city: "上海",
        latitude: 31.23,
        longitude: 121.47,
        scheduledAt: new Date(Date.now() - 60_000).toISOString(),
        capacity: 8,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("固定费用模式未填金额时应拒绝发布", async () => {
    await expect(
      service.create("host-1", {
        title: "固定费用",
        category: "sports" as never,
        city: "上海",
        latitude: 31.23,
        longitude: 121.47,
        scheduledAt: new Date(Date.now() + 3600_000).toISOString(),
        capacity: 8,
        feeMode: "fixed" as never,
        feeCents: 0,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
