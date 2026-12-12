import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HttpStatus } from "@nestjs/common";
import type { AiDebugEvalSnapshot } from "@citybuddy/shared";
import { AdminService } from "../src/modules/admin/admin.service";
import { AiDebugRunRequestDto } from "../src/modules/admin/dto/ai-debug.dto";
import {
  parseEvalSnapshot,
  readLatestEvalSnapshot,
} from "../src/modules/admin/eval-snapshot";
import { createValidationPipe } from "../src/common/pipes/validation.pipe";
import { PrismaService } from "../src/prisma/prisma.service";
import { AiServiceClient } from "../src/common/ai/ai-service.client";
import { EmergencyContactService } from "../src/modules/emergency-contact/emergency-contact.service";
import { CreditService } from "../src/modules/activity-feedback/credit.service";
import { SensitiveWordLibraryService } from "../src/modules/moderation/sensitive-word-library.service";
import { SecretCryptoService } from "../src/common/crypto/secret-crypto.service";
import { ActivityService } from "../src/modules/activity/activity.service";
import { DiscoveryService } from "../src/modules/discovery/discovery.service";

/**
 * 调试台端点（0010a）的单测。
 *
 * 覆盖：请求校验（用**生产那一份**管道）、服务层委派、评测快照读取的三种情况。
 */

const pipe = createValidationPipe();

/** 用生产管道校验请求体 —— 返回值与 HTTP 层一致（成功返回转换后的 DTO）。 */
async function validateBody(body: unknown): Promise<AiDebugRunRequestDto> {
  return (await pipe.transform(body, {
    type: "body",
    metatype: AiDebugRunRequestDto,
  })) as AiDebugRunRequestDto;
}

async function expectRejected(body: unknown, field: string): Promise<void> {
  await expect(validateBody(body)).rejects.toMatchObject({
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    response: {
      code: "VALIDATION_ERROR",
      details: expect.arrayContaining([expect.objectContaining({ field })]),
    },
  });
}

describe("调试台试跑请求校验", () => {
  it("合法请求通过，limit 缺省时由服务层取 10", async () => {
    const dto = await validateBody({ query: "周末滨江羽毛球" });
    expect(dto.query).toBe("周末滨江羽毛球");
    expect(dto.limit).toBeUndefined();
  });

  it("接受显式 limit（1–50 的整数）", async () => {
    expect((await validateBody({ query: "x", limit: 20 })).limit).toBe(20);
  });

  it("空 query → 422 VALIDATION_ERROR", async () => {
    await expectRejected({ query: "" }, "query");
  });

  it("超过 200 字的 query → 422 VALIDATION_ERROR", async () => {
    await expectRejected({ query: "长".repeat(201) }, "query");
  });

  it("limit 越界或非整数 → 422 VALIDATION_ERROR", async () => {
    await expectRejected({ query: "x", limit: 0 }, "limit");
    await expectRejected({ query: "x", limit: 51 }, "limit");
    await expectRejected({ query: "x", limit: 2.5 }, "limit");
  });

  it("多余字段被拒（forbidNonWhitelisted）—— 调试台不接受任何额外参数", async () => {
    await expect(validateBody({ query: "x", rrfK: 10 })).rejects.toMatchObject({
      status: HttpStatus.UNPROCESSABLE_ENTITY,
    });
  });
});

describe("AdminService —— 调试台委派", () => {
  function makeService(discovery: Partial<DiscoveryService>): AdminService {
    return new AdminService(
      {} as unknown as PrismaService,
      {} as unknown as EmergencyContactService,
      {} as unknown as CreditService,
      {} as unknown as SensitiveWordLibraryService,
      {} as unknown as SecretCryptoService,
      {} as unknown as ActivityService,
      discovery as unknown as DiscoveryService,
      // AI 服务客户端（只用于健康探测，0010a）—— 这里给个可控的假实现
      {
        isAvailable: jest.fn().mockResolvedValue(true),
      } as unknown as AiServiceClient,
    );
  }

  it("试跑原样委派给 DiscoveryService.debugRun（不另写一份检索逻辑）", async () => {
    const debugRun = jest.fn().mockResolvedValue({ query: "q" });
    const service = makeService({ debugRun } as never);

    await service.aiDebugRun("周末羽毛球", 5);

    expect(debugRun).toHaveBeenCalledWith("周末羽毛球", 5);
  });

  it("limit 缺省时用 10", async () => {
    const debugRun = jest.fn().mockResolvedValue({ query: "q" });
    const service = makeService({ debugRun } as never);

    await service.aiDebugRun("周末羽毛球");

    expect(debugRun).toHaveBeenCalledWith("周末羽毛球", 10);
  });
});

describe("评测快照读取", () => {
  const validResult = {
    date: "2026-11-15",
    intentMode: "llm",
    intentSourceCounts: { llm: 25 },
    strategies: {},
    results: {
      sparse: {
        avgRecall: 0.608,
        avgMrr: 0.498,
        avgNdcg: 0.579,
        noMatchFalsePositive: 4,
        totalFalsePositives: 52,
      },
      "hybrid-all": {
        avgRecall: 0.888,
        avgMrr: 0.69,
        avgNdcg: 0.831,
        noMatchFalsePositive: 0,
        totalFalsePositives: 146,
      },
    },
    cases: { sparse: [{ id: "q01" }, { id: "q02" }] },
  };

  function withTempDir(
    files: Record<string, string>,
    run: (dir: string) => void,
  ): void {
    const dir = mkdtempSync(join(tmpdir(), "citybuddy-eval-"));
    try {
      for (const [name, content] of Object.entries(files)) {
        writeFileSync(join(dir, name), content, "utf8");
      }
      run(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it("正常读取：返回指标、日期、口径与样本量", () => {
    withTempDir(
      { "2026-11-15-retrieval-llm-intent.json": JSON.stringify(validResult) },
      (dir) => {
        const snapshot = readLatestEvalSnapshot(dir);
        expect(snapshot).not.toBeNull();
        expect(snapshot?.date).toBe("2026-11-15");
        expect(snapshot?.intentMode).toBe("llm");
        expect(snapshot?.sampleSize).toBe(2);
        expect(snapshot?.file).toBe("2026-11-15-retrieval-llm-intent.json");
        expect(snapshot?.strategies.map((s) => s.strategy).sort()).toEqual([
          "hybrid-all",
          "sparse",
        ]);
      },
    );
  });

  it("目录不存在 → null（不抛错）", () => {
    expect(
      readLatestEvalSnapshot(join(tmpdir(), "citybuddy-does-not-exist-0010a")),
    ).toBeNull();
  });

  it("唯一的候选文件损坏 → null", () => {
    withTempDir({ "2026-11-15-retrieval.json": "{ 这不是 JSON" }, (dir) => {
      expect(readLatestEvalSnapshot(dir)).toBeNull();
    });
  });

  it("最新的一份坏了 → 回落到次新的好文件", () => {
    withTempDir(
      {
        "2026-11-15-retrieval.json": JSON.stringify({
          ...validResult,
          intentMode: "rules",
        }),
        "2026-12-01-retrieval-llm-intent.json": "{ 坏了",
      },
      (dir) => {
        const snapshot = readLatestEvalSnapshot(dir);
        expect(snapshot?.date).toBe("2026-11-15");
        expect(snapshot?.intentMode).toBe("rules");
      },
    );
  });

  it("同日优先 llm 口径，其次优先非采样文件", () => {
    withTempDir(
      {
        "2026-11-15-retrieval.json": JSON.stringify({
          ...validResult,
          intentMode: "rules",
        }),
        "2026-11-15-retrieval-llm-intent-s2.json": JSON.stringify(validResult),
        "2026-11-15-retrieval-llm-intent.json": JSON.stringify(validResult),
      },
      (dir) => {
        expect(readLatestEvalSnapshot(dir)?.file).toBe(
          "2026-11-15-retrieval-llm-intent.json",
        );
      },
    );
  });

  it("不读 baseline-keyword 与 degraded 快照", () => {
    withTempDir(
      {
        "2026-12-09-baseline-keyword.json": JSON.stringify(validResult),
        "2026-12-09-degraded.json": JSON.stringify(validResult),
      },
      (dir) => {
        expect(readLatestEvalSnapshot(dir)).toBeNull();
      },
    );
  });

  it("口径不明的文件被跳过（旧文件没有 intentMode）", () => {
    withTempDir(
      {
        "2026-11-12-retrieval.json": JSON.stringify({
          ...validResult,
          intentMode: undefined,
        }),
      },
      (dir) => {
        expect(readLatestEvalSnapshot(dir)).toBeNull();
      },
    );
  });

  it("指标缺字段的文件被跳过（不返回半截数字）", () => {
    const broken = {
      ...validResult,
      results: { sparse: { avgRecall: 0.6 } },
    };
    expect(parseEvalSnapshot("2026-11-15-retrieval.json", broken)).toBeNull();
  });
});

describe("AdminService —— 评测快照端点", () => {
  it("读得到就返回快照、读不到就返回 null —— 两种情况都不抛错", () => {
    const service = new AdminService(
      {} as unknown as PrismaService,
      {} as unknown as EmergencyContactService,
      {} as unknown as CreditService,
      {} as unknown as SensitiveWordLibraryService,
      {} as unknown as SecretCryptoService,
      {} as unknown as ActivityService,
      {} as unknown as DiscoveryService,
      // AI 服务客户端（只用于健康探测，0010a）—— 这些用例不碰它
      {} as unknown as AiServiceClient,
    );

    // 目录定位会从 cwd 与本文件位置往上找 `evals/results`：
    // 在仓库里跑就是真实快照，部署镜像里没有 `evals/` 就是 null。
    // 所以这里不断言具体值，只断言「不抛错 + 返回的形状合法」。
    // 调用本身不抛错就是「不抛错」的断言（抛了这条用例直接红）
    const result: AiDebugEvalSnapshot | null = service.aiDebugEval();

    if (result !== null) {
      expect(result.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(["rules", "llm"]).toContain(result.intentMode);
      expect(result.strategies.length).toBeGreaterThan(0);
    }
  });
});
