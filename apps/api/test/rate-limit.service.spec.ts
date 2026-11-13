import { ConfigService } from "@nestjs/config";
import { DiscoveryRateLimiter } from "../src/modules/discovery/rate-limit.service";

/**
 * 限流器的单测（任务 6.4）。
 *
 * 限流保护的是成本（每次匹配都是一次 LLM + embedding 调用），
 * 所以重点是：**该限的限住，不该限的别限**。
 */

function makeLimiter(options?: {
  max?: number;
  windowMs?: number;
  nodeEnv?: string;
}) {
  const configGet = jest.fn((key: string) => {
    if (key === "app.discoveryRateLimitMax") return options?.max ?? 3;
    if (key === "app.discoveryRateLimitWindowMs")
      return options?.windowMs ?? 60_000;
    if (key === "app.nodeEnv") return options?.nodeEnv ?? "production";
    return undefined;
  });
  return new DiscoveryRateLimiter({
    get: configGet,
  } as unknown as ConfigService);
}

describe("DiscoveryRateLimiter —— 限流", () => {
  it("未超过上限时不限流", () => {
    const limiter = makeLimiter({ max: 3 });

    for (let i = 0; i < 3; i++) {
      const decision = limiter.check("user-1");
      expect(decision.limited).toBe(false);
      expect(decision.used).toBe(i + 1);
    }
  });

  it("超过上限后限流", () => {
    const limiter = makeLimiter({ max: 3 });

    limiter.check("user-1");
    limiter.check("user-1");
    limiter.check("user-1");
    const decision = limiter.check("user-1");

    expect(decision.limited).toBe(true);
    expect(decision.remaining).toBe(0);
    expect(decision.reason).toBe("over-limit");
  });

  it("按用户分别计数 —— 别人的高频不影响我", () => {
    const limiter = makeLimiter({ max: 1 });

    expect(limiter.check("user-1").limited).toBe(false);
    expect(limiter.check("user-1").limited).toBe(true);
    expect(limiter.check("user-2").limited).toBe(false);
  });

  it("窗口外的调用不计入 —— 滑窗过期后恢复", () => {
    const limiter = makeLimiter({ max: 1, windowMs: 50 });

    expect(limiter.check("user-1").limited).toBe(false);
    expect(limiter.check("user-1").limited).toBe(true);

    // 窗口过去（50ms）后再来一次 —— 允许
    jest.spyOn(Date, "now").mockReturnValue(Date.now() + 60);
    expect(limiter.check("user-1").limited).toBe(false);
    jest.restoreAllMocks();
  });

  it("超限的调用不继续计数 —— 否则一次突发会拖很久才恢复", () => {
    const limiter = makeLimiter({ max: 1, windowMs: 50 });

    limiter.check("user-1");
    limiter.check("user-1"); // 超限，不该被计数
    limiter.check("user-1"); // 再超限，也不该被计数

    jest.spyOn(Date, "now").mockReturnValue(Date.now() + 60);
    const decision = limiter.check("user-1");
    jest.restoreAllMocks();

    expect(decision.limited).toBe(false);
    expect(decision.used).toBe(1);
  });
});

describe("DiscoveryRateLimiter —— 白名单", () => {
  it("运营号（operator）豁免", () => {
    const limiter = makeLimiter({ max: 1 });

    for (let i = 0; i < 5; i++) {
      const decision = limiter.check("operator-1", ["operator"]);
      expect(decision.limited).toBe(false);
      expect(decision.exempt).toBe(true);
      expect(decision.reason).toBe("whitelisted-role");
    }
  });

  it("管理员（admin）豁免", () => {
    const limiter = makeLimiter({ max: 1 });

    const decision = limiter.check("admin-1", ["admin"]);
    expect(decision.limited).toBe(false);
    expect(decision.reason).toBe("whitelisted-role");
  });

  it("非生产环境豁免", () => {
    const limiter = makeLimiter({ max: 1, nodeEnv: "development" });

    for (let i = 0; i < 5; i++) {
      const decision = limiter.check("user-1");
      expect(decision.limited).toBe(false);
      expect(decision.reason).toBe("non-production");
    }
  });

  it("普通会员在生产环境不豁免", () => {
    const limiter = makeLimiter({ max: 1, nodeEnv: "production" });

    expect(limiter.check("user-1", ["member"]).limited).toBe(false);
    expect(limiter.check("user-1", ["member"]).limited).toBe(true);
  });
});
