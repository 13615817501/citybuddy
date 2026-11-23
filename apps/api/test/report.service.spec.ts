import {
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { ReportService } from "../src/modules/report/report.service";
import { ReportTargetTypeDto } from "../src/modules/report/dto/report.dto";
import type { ReportRepository } from "../src/modules/report/report.repository";

/** 取异常里的业务错误码与 HTTP 状态码。 */
function errorShape(error: unknown): { status: number; code: string } {
  const response = (
    error as { getResponse?: () => { code?: string } }
  ).getResponse?.();
  const status = (error as { getStatus?: () => number }).getStatus?.() ?? 0;
  return { status, code: response?.code ?? "" };
}

const ACTIVITY_ID = "00000000-0000-4000-8000-000000000001";
const USER_ID = "00000000-0000-4000-8000-000000000002";

function makeService() {
  const repository = {
    activityExists: jest.fn().mockResolvedValue(true),
    userExists: jest.fn().mockResolvedValue(true),
    create: jest
      .fn()
      .mockImplementation(async (data: Record<string, unknown>) => ({
        id: "report-1",
        ...data,
        status: "PENDING",
        resolution: null,
        createdAt: new Date("2026-11-23T00:00:00.000Z"),
        updatedAt: new Date("2026-11-23T00:00:00.000Z"),
      })),
  } as unknown as ReportRepository;

  return { service: new ReportService(repository), repository };
}

describe("ReportService —— 提交举报（0008c-1）", () => {
  it("举报活动：受理并以待处理状态写入", async () => {
    const { service } = makeService();

    const result = await service.submit("reporter-1", {
      targetType: ReportTargetTypeDto.ACTIVITY,
      targetId: ACTIVITY_ID,
      reason: "活动内容违规",
    });

    expect(result.status).toBe("pending");
    expect(result.targetType).toBe("activity");
    expect(result.reason).toBe("活动内容违规");
  });

  /**
   * ⚠️ **这条是本轮的核心**：举报团长滥用联系方式时 `targetType` 是 `user` ——
   * 而 `target_id` 曾经挂着指向 `activities` 的**伪外键**，
   * 那会让这条举报**必然插不进去**（实测报 FK 违反）。
   */
  it("举报用户：受理，且写入的是**用户外键那一列**", async () => {
    const { service, repository } = makeService();

    const result = await service.submit("reporter-1", {
      targetType: ReportTargetTypeDto.USER,
      targetId: USER_ID,
      reason: "团长用这个号码骚扰我",
    });

    expect(result.targetType).toBe("user");
    const call = (repository.create as jest.Mock).mock.calls[0][0];
    expect(call.targetUserId).toBe(USER_ID);
    // ⚠️ **活动那列必须为空** —— 两列各带各的外键
    expect(call.targetActivityId).toBeNull();
    expect(call.targetId).toBe(USER_ID);
  });

  it("举报活动：写入的是**活动外键那一列**，用户列留空", async () => {
    const { service, repository } = makeService();

    await service.submit("reporter-1", {
      targetType: ReportTargetTypeDto.ACTIVITY,
      targetId: ACTIVITY_ID,
      reason: "活动内容违规",
    });

    const call = (repository.create as jest.Mock).mock.calls[0][0];
    expect(call.targetActivityId).toBe(ACTIVITY_ID);
    expect(call.targetUserId).toBeNull();
  });

  it("举报原因不能为空 —— 空白字符也算空", async () => {
    const { service, repository } = makeService();

    const error = await service
      .submit("reporter-1", {
        targetType: ReportTargetTypeDto.ACTIVITY,
        targetId: ACTIVITY_ID,
        reason: "   ",
      })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(UnprocessableEntityException);
    expect(errorShape(error)).toEqual({
      status: 422,
      code: "VALIDATION_ERROR",
    });
    expect(repository.create as jest.Mock).not.toHaveBeenCalled();
  });

  it("被举报的活动不存在时拒绝（404）", async () => {
    const { service, repository } = makeService();
    (repository.activityExists as jest.Mock).mockResolvedValue(false);

    const error = await service
      .submit("reporter-1", {
        targetType: ReportTargetTypeDto.ACTIVITY,
        targetId: ACTIVITY_ID,
        reason: "活动内容违规",
      })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(NotFoundException);
    expect(errorShape(error)).toEqual({
      status: 404,
      code: "ACTIVITY_NOT_FOUND",
    });
    expect(repository.create as jest.Mock).not.toHaveBeenCalled();
  });

  it("被举报的用户不存在时拒绝（404）", async () => {
    const { service, repository } = makeService();
    (repository.userExists as jest.Mock).mockResolvedValue(false);

    const error = await service
      .submit("reporter-1", {
        targetType: ReportTargetTypeDto.USER,
        targetId: USER_ID,
        reason: "团长用这个号码骚扰我",
      })
      .catch((e: unknown) => e);

    expect(errorShape(error)).toEqual({
      status: 404,
      code: "USER_NOT_FOUND",
    });
    expect(repository.create as jest.Mock).not.toHaveBeenCalled();
  });

  it("举报人身份记在 reporterId 上（举报记录要能追溯到人）", async () => {
    const { service, repository } = makeService();

    await service.submit("reporter-1", {
      targetType: ReportTargetTypeDto.USER,
      targetId: USER_ID,
      reason: "团长用这个号码骚扰我",
    });

    const call = (repository.create as jest.Mock).mock.calls[0][0];
    expect(call.reporterId).toBe("reporter-1");
  });
});
