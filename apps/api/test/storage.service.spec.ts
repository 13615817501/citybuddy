import { Test } from "@nestjs/testing";
import { ConfigService } from "@nestjs/config";
import { ServiceUnavailableException } from "@nestjs/common";
import { StorageService } from "../src/modules/storage/storage.service";
import { isCoverKey } from "../src/common/constants/cover-keys";

// ---- mock 掉 AWS SDK：只关心「我们怎么调它」，不关心 SDK 内部
// 变量名必须以 mock 开头 —— jest 的模块工厂不允许引用外部变量（除非是 mock 前缀）
const mockSend = jest.fn();
const mockGetSignedUrl = jest.fn();
/** 交给 getSignedUrl 的那个命令（预签名的命令不经过 send） */
let mockSignedCommand: unknown;
/** S3Client 被 new 了几次（用来断言「惰性创建」） */
let mockClientCount = 0;
/** 记录发出去过的命令：{ 名字, 入参 } */
let mockSent: { name: string; input: Record<string, unknown> }[] = [];

jest.mock("@aws-sdk/client-s3", () => {
  class HeadBucketCommand {
    input: unknown;
    constructor(input: unknown) {
      this.input = input;
    }
  }
  class CreateBucketCommand {
    input: unknown;
    constructor(input: unknown) {
      this.input = input;
    }
  }
  class GetBucketPolicyCommand {
    input: unknown;
    constructor(input: unknown) {
      this.input = input;
    }
  }
  class PutBucketPolicyCommand {
    input: unknown;
    constructor(input: unknown) {
      this.input = input;
    }
  }
  class PutObjectCommand {
    input: unknown;
    constructor(input: unknown) {
      this.input = input;
    }
  }
  class S3Client {
    config: unknown;
    constructor(config: unknown) {
      this.config = config;
      mockClientCount += 1;
    }
    send(command: unknown) {
      return mockSend(command);
    }
  }
  return {
    S3Client,
    HeadBucketCommand,
    CreateBucketCommand,
    GetBucketPolicyCommand,
    PutBucketPolicyCommand,
    PutObjectCommand,
  };
});
jest.mock("@aws-sdk/s3-request-presigner", () => ({
  getSignedUrl: jest.fn((...args: unknown[]) => {
    // 记下被预签名的那个命令（断言 Content-Type 约束要用）
    mockSignedCommand = args[1];
    return mockGetSignedUrl(...args);
  }),
}));

/** 造一个 S3 侧的错误（带 name，S3 的错误码都在 name 上）。 */
function s3Error(name: string, message = name): Error & { name: string } {
  const error = new Error(message) as Error & { name: string };
  error.name = name;
  return error;
}

/**
 * StorageService 的单测。
 *
 * 覆盖：对象 key 的格式、公开地址的派生、TTL 取自配置、桶自建与公开读策略、
 * 以及**客户端惰性创建**（构造时不 new，用到才 new）。
 */
describe("StorageService", () => {
  let service: StorageService;

  const configValues: Record<string, unknown> = {
    "app.s3Endpoint": "http://localhost:9000",
    "app.s3Region": "us-east-1",
    "app.s3AccessKey": "testkey",
    "app.s3SecretKey": "testsecret",
    "app.s3Bucket": "citybuddy",
    "app.s3ForcePathStyle": true,
    "app.s3PublicBaseUrl": "http://localhost:9000/citybuddy",
    "app.s3UploadUrlTtlSeconds": 900,
  };

  // 每个用例都重新装一遍实现 —— resetAllMocks 会把 jest.fn 的实现一起清掉
  const configGet = jest.fn((key: string, fallback?: unknown) =>
    key in configValues ? configValues[key] : fallback,
  );

  /** 按命令名找发出的命令 */
  function sentNamed(name: string) {
    return mockSent.filter((c) => c.name === name);
  }

  beforeEach(async () => {
    jest.resetAllMocks();
    mockClientCount = 0;
    mockSent = [];

    const { getSignedUrl } = jest.requireMock("@aws-sdk/s3-request-presigner");
    getSignedUrl.mockImplementation((...args: unknown[]) => {
      // 记下被预签名的那个命令（断言 Content-Type 约束要用）
      mockSignedCommand = args[1];
      return mockGetSignedUrl(...args);
    });

    mockGetSignedUrl.mockResolvedValue(
      "http://localhost:9000/citybuddy/activities/2026/11/x.jpg?X-Amz-Signature=abc",
    );
    mockSignedCommand = undefined;
    // 默认：桶存在、桶上没有策略（→ 补一份公开读策略）
    mockSend.mockImplementation(
      async (command: { constructor: { name: string }; input: unknown }) => {
        mockSent.push({
          name: command.constructor.name,
          input: (command.input ?? {}) as Record<string, unknown>,
        });
        if (command.constructor.name === "GetBucketPolicyCommand") {
          throw s3Error("NoSuchBucketPolicy");
        }
        return {};
      },
    );
    configGet.mockImplementation((key: string, fallback?: unknown) =>
      key in configValues ? configValues[key] : fallback,
    );

    const moduleRef = await Test.createTestingModule({
      providers: [
        StorageService,
        { provide: ConfigService, useValue: { get: configGet } },
      ],
    }).compile();

    service = moduleRef.get(StorageService);
  });

  it("构造时不会创建 S3 客户端（惰性，避免启动依赖对象存储）", () => {
    expect(mockClientCount).toBe(0);
  });

  it("第一次签地址时才创建 S3 客户端", async () => {
    await service.createCoverUploadUrl({
      fileName: "封面.jpg",
      contentType: "image/jpeg",
    });

    expect(mockClientCount).toBe(1);
  });

  it("返回的 coverKey 符合对象 key 的格式约定", async () => {
    const result = await service.createCoverUploadUrl({
      fileName: "封面.jpg",
      contentType: "image/jpeg",
    });

    expect(isCoverKey(result.coverKey)).toBe(true);
    expect(result.coverKey.startsWith("activities/")).toBe(true);
    expect(result.coverKey.endsWith(".jpg")).toBe(true);
  });

  it("coverUrl 由公开地址前缀 + 对象 key 拼出", async () => {
    const result = await service.createCoverUploadUrl({
      fileName: "封面.jpg",
      contentType: "image/jpeg",
    });

    expect(result.coverUrl).toBe(
      `http://localhost:9000/citybuddy/${result.coverKey}`,
    );
  });

  it("有效期取自配置", async () => {
    const result = await service.createCoverUploadUrl({
      fileName: "封面.jpg",
      contentType: "image/jpeg",
    });

    expect(result.expiresIn).toBe(900);
    expect(mockGetSignedUrl).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      { expiresIn: 900 },
    );
  });

  it("签名的 PUT 请求带上了 Content-Type 约束", async () => {
    await service.createCoverUploadUrl({
      fileName: "封面.jpg",
      contentType: "image/png",
    });

    // 预签名的命令不经过 send()，而是直接交给 getSignedUrl
    const signed = mockSignedCommand as
      | { constructor: { name: string }; input: Record<string, unknown> }
      | undefined;
    expect(signed?.constructor.name).toBe("PutObjectCommand");
    expect(signed?.input.ContentType).toBe("image/png");
    expect(signed?.input.Bucket).toBe("citybuddy");
  });

  it("桶不存在时自动建桶（本地 MinIO 不会自动建）", async () => {
    mockSend.mockImplementation(
      async (command: { constructor: { name: string }; input: unknown }) => {
        mockSent.push({
          name: command.constructor.name,
          input: (command.input ?? {}) as Record<string, unknown>,
        });
        if (command.constructor.name === "HeadBucketCommand") {
          throw s3Error("NotFound");
        }
        if (command.constructor.name === "GetBucketPolicyCommand") {
          throw s3Error("NoSuchBucketPolicy");
        }
        return {};
      },
    );

    await service.createCoverUploadUrl({
      fileName: "封面.jpg",
      contentType: "image/jpeg",
    });

    expect(sentNamed("CreateBucketCommand")).toHaveLength(1);
    expect(sentNamed("CreateBucketCommand")[0].input).toEqual({
      Bucket: "citybuddy",
    });
  });

  it("桶已存在时不会重复建桶", async () => {
    await service.createCoverUploadUrl({
      fileName: "封面.jpg",
      contentType: "image/jpeg",
    });

    expect(sentNamed("CreateBucketCommand")).toHaveLength(0);
  });

  it("桶上没有策略时补一份只放开 GetObject 的公开读策略", async () => {
    await service.createCoverUploadUrl({
      fileName: "封面.jpg",
      contentType: "image/jpeg",
    });

    const policies = sentNamed("PutBucketPolicyCommand");
    expect(policies).toHaveLength(1);
    const policy = JSON.parse(policies[0].input.Policy as string) as {
      Statement: { Action: string[]; Resource: string[] }[];
    };
    expect(policy.Statement[0].Action).toEqual(["s3:GetObject"]);
    expect(policy.Statement[0].Resource).toEqual(["arn:aws:s3:::citybuddy/*"]);
  });

  it("桶上已有策略时不动它（生产的策略可能更严）", async () => {
    mockSend.mockImplementation(
      async (command: { constructor: { name: string }; input: unknown }) => {
        mockSent.push({
          name: command.constructor.name,
          input: (command.input ?? {}) as Record<string, unknown>,
        });
        if (command.constructor.name === "GetBucketPolicyCommand") {
          return { Policy: '{"Version":"2012-10-17"}' };
        }
        return {};
      },
    );

    await service.createCoverUploadUrl({
      fileName: "封面.jpg",
      contentType: "image/jpeg",
    });

    expect(sentNamed("PutBucketPolicyCommand")).toHaveLength(0);
  });

  it("读策略失败但原因不是「没有策略」时跳过，不挡住上传", async () => {
    mockSend.mockImplementation(
      async (command: { constructor: { name: string }; input: unknown }) => {
        mockSent.push({
          name: command.constructor.name,
          input: (command.input ?? {}) as Record<string, unknown>,
        });
        if (command.constructor.name === "GetBucketPolicyCommand") {
          throw s3Error("AccessDenied");
        }
        return {};
      },
    );

    const result = await service.createCoverUploadUrl({
      fileName: "封面.jpg",
      contentType: "image/jpeg",
    });

    expect(result.coverKey).toBeTruthy();
    expect(sentNamed("PutBucketPolicyCommand")).toHaveLength(0);
  });

  it("建桶时提示「已属于你」不算失败", async () => {
    mockSend.mockImplementation(
      async (command: { constructor: { name: string }; input: unknown }) => {
        mockSent.push({
          name: command.constructor.name,
          input: (command.input ?? {}) as Record<string, unknown>,
        });
        switch (command.constructor.name) {
          case "HeadBucketCommand":
            throw s3Error("NotFound");
          case "CreateBucketCommand":
            throw s3Error("BucketAlreadyOwnedByYou");
          case "GetBucketPolicyCommand":
            throw s3Error("NoSuchBucketPolicy");
          default:
            return {};
        }
      },
    );

    const result = await service.createCoverUploadUrl({
      fileName: "封面.jpg",
      contentType: "image/jpeg",
    });

    expect(result.coverKey).toBeTruthy();
    expect(sentNamed("CreateBucketCommand")).toHaveLength(1);
  });

  it("对象存储不可用时抛 503 STORAGE_SERVICE_UNAVAILABLE", async () => {
    mockSend.mockRejectedValue(new Error("connection refused"));

    const error = await service
      .createCoverUploadUrl({
        fileName: "封面.jpg",
        contentType: "image/jpeg",
      })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ServiceUnavailableException);
    const response = (
      error as { getResponse: () => { code: string } }
    ).getResponse();
    expect(response.code).toBe("STORAGE_SERVICE_UNAVAILABLE");
  });
});
