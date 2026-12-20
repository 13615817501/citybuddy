import { ConfigService } from "@nestjs/config";
import {
  ActivityRepository,
  type ActivityRow,
} from "../src/modules/activity/activity.repository";
import { ActivityService } from "../src/modules/activity/activity.service";
import { ActivityFeedbackRepository } from "../src/modules/activity-feedback/activity-feedback.repository";
import { CreditService } from "../src/modules/activity-feedback/credit.service";
import { StorageService } from "../src/modules/storage/storage.service";
import { SecretCryptoService } from "../src/common/crypto/secret-crypto.service";
import {
  EMBEDDING_DIM,
  EmbeddingService,
  buildEmbeddingText,
} from "../src/modules/activity/embedding.service";
import { PrismaService } from "../src/prisma/prisma.service";

const DIM = EMBEDDING_DIM;

/** 造一个长度为 dim 的向量。 */
const makeVector = (dim: number, fill = 0.1): number[] =>
  new Array(dim).fill(fill);

describe("buildEmbeddingText", () => {
  const activity = {
    title: "周末羽毛球约球",
    description: "新手友好，提供球拍",
    tags: ["羽毛球", "运动"],
    category: "SPORTS",
    district: "浦东新区",
  };

  it("应包含标题、描述、标签、类别、区域", () => {
    const text = buildEmbeddingText(activity);
    expect(text).toContain("周末羽毛球约球");
    expect(text).toContain("新手友好，提供球拍");
    expect(text).toContain("羽毛球 运动");
    expect(text).toContain("SPORTS");
    expect(text).toContain("浦东新区");
  });

  it("标题只出现一次（与 BM25 语料不同，避免稀释语义信号）", () => {
    const text = buildEmbeddingText(activity);
    const occurrences = text.split("周末羽毛球约球").length - 1;
    expect(occurrences).toBe(1);
  });

  it("缺失的可选字段不应产生多余空白", () => {
    const text = buildEmbeddingText({
      title: "标题",
      description: null,
      tags: null,
      category: "OTHER",
      district: null,
    });
    expect(text).toBe("标题 OTHER");
  });
});

describe("EmbeddingService", () => {
  let service: EmbeddingService;
  let repository: {
    findById: jest.Mock;
    updateEmbedding: jest.Mock;
  };
  let fetchMock: jest.Mock;

  const config = new ConfigService({
    app: { aiServiceUrl: "http://ai.test", aiServiceApiKey: "test-key" },
    EMBEDDING_DIM: String(DIM),
  });

  const okResponse = (body: unknown) => ({
    ok: true,
    status: 200,
    json: async () => body,
  });

  beforeEach(() => {
    repository = { findById: jest.fn(), updateEmbedding: jest.fn() };
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof global.fetch;

    service = new EmbeddingService(
      config,
      repository as unknown as ActivityRepository,
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("正常返回时向量的条数与输入文本一致", async () => {
    const vectors = [makeVector(DIM), makeVector(DIM, 0.2)];
    fetchMock.mockResolvedValue(okResponse({ vectors, dim: DIM }));

    const result = await service.embed(["a", "b"]);

    expect(result).toEqual(vectors);
    expect(result).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://ai.test/api/v1/embedding");
    expect(init.headers["X-API-Key"]).toBe("test-key");
    expect(JSON.parse(init.body)).toEqual({ texts: ["a", "b"] });
  });

  it("维度不符时应返回 null（不抛），避免污染 dense 通道", async () => {
    fetchMock.mockResolvedValue(
      okResponse({ vectors: [makeVector(768)], dim: 768 }),
    );

    await expect(service.embed(["a"])).resolves.toBeNull();
  });

  it("响应里的 dim 与期望不一致时应返回 null", async () => {
    fetchMock.mockResolvedValue(
      okResponse({ vectors: [makeVector(DIM)], dim: 512 }),
    );

    await expect(service.embed(["a"])).resolves.toBeNull();
  });

  it("向量条数与文本条数不一致时应返回 null", async () => {
    fetchMock.mockResolvedValue(okResponse({ vectors: [makeVector(DIM)] }));

    await expect(service.embed(["a", "b"])).resolves.toBeNull();
  });

  it("AI 服务返回 500 时应返回 null", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500 });

    await expect(service.embed(["a"])).resolves.toBeNull();
  });

  it("AI 服务不可用（网络异常）时应返回 null", async () => {
    fetchMock.mockRejectedValue(new Error("ECONNREFUSED"));

    await expect(service.embed(["a"])).resolves.toBeNull();
  });

  it("同步失败时不应写库，也不应抛异常", async () => {
    repository.findById.mockResolvedValue({
      id: "activity-1",
      title: "标题",
      description: "描述",
      tags: ["标签"],
      category: "SPORTS",
      district: "浦东新区",
    } as unknown as ActivityRow);
    fetchMock.mockResolvedValue({ ok: false, status: 503 });

    await expect(service.syncActivity("activity-1")).resolves.toBeUndefined();
    expect(repository.updateEmbedding).not.toHaveBeenCalled();
  });

  it("同步成功时应把向量写进库", async () => {
    const vector = makeVector(DIM, 0.3);
    repository.findById.mockResolvedValue({
      id: "activity-1",
      title: "标题",
      description: "描述",
      tags: ["标签"],
      category: "SPORTS",
      district: "浦东新区",
    } as unknown as ActivityRow);
    fetchMock.mockResolvedValue(okResponse({ vectors: [vector], dim: DIM }));

    await service.syncActivity("activity-1");

    expect(repository.updateEmbedding).toHaveBeenCalledTimes(1);
    expect(repository.updateEmbedding).toHaveBeenCalledWith(
      "activity-1",
      vector,
    );
  });

  it("活动不存在时应直接返回，不调用 AI 服务", async () => {
    repository.findById.mockResolvedValue(null);

    await service.syncActivity("missing");

    expect(fetchMock).not.toHaveBeenCalled();
    expect(repository.updateEmbedding).not.toHaveBeenCalled();
  });
});

describe("ActivityRepository.updateEmbedding", () => {
  it("应走 raw SQL（$executeRaw），而不是 Prisma 的 update", async () => {
    const prisma = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      activity: { update: jest.fn() },
    };
    const repository = new ActivityRepository(
      prisma as unknown as PrismaService,
    );

    await repository.updateEmbedding("activity-1", [0.1, 0.2]);

    expect(prisma.activity.update).not.toHaveBeenCalled();
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);

    const query = prisma.$executeRaw.mock.calls[0][0] as unknown as {
      strings: string[];
      values: unknown[];
    };
    // 值走参数绑定，不做字符串拼接
    expect(query.values).toEqual(["[0.1,0.2]", "activity-1"]);
    const sql = query.strings.join("?");
    expect(sql).toContain("UPDATE activities");
    expect(sql).toContain("::vector");
    expect(sql).toContain("::uuid");
    expect(sql).toContain("updated_at = NOW()");
  });
});

describe("ActivityService 发布后触发向量化", () => {
  const dto = {
    title: "周末爬山",
    category: "outdoor" as never,
    city: "上海",
    // ⚠️ 活动区域与团长联系方式是发局必填（0013）
    district: "浦东",
    hostContactPhone: "13800138000",
    latitude: 31.23,
    longitude: 121.47,
    scheduledAt: new Date(Date.now() + 3600_000).toISOString(),
    capacity: 8,
  };

  const row = {
    id: "activity-1",
    hostId: "host-1",
    host: { nickname: "阿明", creditScore: 700 },
    isOfficial: false,
    title: "周末爬山",
    coverUrl: null,
    coverKey: null,
    description: "轻松路线",
    category: "OUTDOOR",
    tags: ["爬山"],
    city: "上海",
    district: "浦东",
    address: null,
    latitude: 31.23,
    longitude: 121.47,
    scheduledAt: new Date(Date.now() + 3600_000),
    durationMinutes: 120,
    endsAt: new Date(Date.now() + 3600_000 + 120 * 60_000),
    capacity: 8,
    enrolledCount: 0,
    feeMode: "FREE",
    feeCents: null,
    status: "OPEN",
    aiSummary: null,
    createdAt: new Date(),
  };

  const build = (syncActivity: jest.Mock) => {
    const repository = {
      create: jest.fn().mockResolvedValue(row),
    } as unknown as ActivityRepository;
    // StorageService 只在「签上传地址 / 派生公开地址」时用得上，这里给个假实现
    const storage = {
      publicBaseUrl: "http://localhost:9000/citybuddy",
      publicUrlOf: (key: string) => `http://localhost:9000/citybuddy/${key}`,
    } as unknown as StorageService;
    const embedding = { syncActivity } as unknown as EmbeddingService;
    // 合规判定与 AI 客户端：本用例只关心「发布后触发向量化」，这两样一律放行
    const moderation = {
      checkText: jest.fn().mockResolvedValue({
        passed: true,
        hits: [],
        categories: [],
        degraded: false,
      }),
      checkCoverImage: jest.fn().mockResolvedValue({
        passed: true,
        hits: [],
        categories: [],
        degraded: false,
      }),
    };
    const ai = { post: jest.fn() };
    // 评价汇总与有效信用分：活动详情要展示团长的评价（0006c 之后新增的依赖）
    const feedbackRepository = {
      statsOfMany: jest.fn().mockResolvedValue(new Map()),
      statsOf: jest.fn().mockResolvedValue({
        average: null,
        count: 0,
        attendedCount: 0,
        absentCount: 0,
      }),
    } as unknown as ActivityFeedbackRepository;
    const creditService = {
      effectiveScores: jest.fn().mockResolvedValue(new Map()),
      effectiveScore: jest.fn().mockResolvedValue(60),
    } as unknown as CreditService;
    // 团长联系方式的加解密（0008c-1）—— 本用例不关心，放个放行实现即可
    const crypto = {
      encryptHostContact: jest
        .fn()
        .mockImplementation((plain: string) => plain),
      decryptHostContact: jest.fn().mockImplementation((c: string) => c),
    } as unknown as SecretCryptoService;
    return {
      service: new ActivityService(
        repository,
        storage,
        moderation as never,
        ai as never,
        crypto,
        embedding,
        feedbackRepository,
        creditService,
      ),
      repository,
    };
  };

  it("创建成功后应触发一次向量化，且不等待它完成", async () => {
    let resolveSync: () => void = () => undefined;
    const syncActivity = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveSync = resolve;
        }),
    );
    const { service } = build(syncActivity);

    const activity = await service.create("host-1", dto);

    expect(activity.id).toBe("activity-1");
    expect(syncActivity).toHaveBeenCalledTimes(1);
    expect(syncActivity).toHaveBeenCalledWith("activity-1");
    // 活动已经返回，向量化仍在后台挂着 —— 不阻塞发布
    resolveSync();
  });

  it("向量化抛错时活动仍应发布成功（失败不影响发布）", async () => {
    const syncActivity = jest
      .fn()
      .mockRejectedValue(new Error("ai-service down"));
    const { service } = build(syncActivity);

    await expect(service.create("host-1", dto)).resolves.toMatchObject({
      id: "activity-1",
    });
    await Promise.resolve();
    expect(syncActivity).toHaveBeenCalledTimes(1);
  });
});
