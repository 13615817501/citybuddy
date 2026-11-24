import { randomBytes, scryptSync } from "node:crypto";
import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { ConfigService } from "@nestjs/config";
import type { JwtService } from "@nestjs/jwt";
import { AuthService } from "../src/modules/auth/auth.service";
import { RolesGuard } from "../src/common/guards/roles.guard";
import { ActivityController } from "../src/modules/activity/activity.controller";
import { ActivityFeedbackController } from "../src/modules/activity-feedback/activity-feedback.controller";
import { DiscoveryController } from "../src/modules/discovery/discovery.controller";
import { EmergencyContactController } from "../src/modules/emergency-contact/emergency-contact.controller";
import { EnrollmentController } from "../src/modules/enrollment/enrollment.controller";
import { ReportController } from "../src/modules/report/report.controller";
import { UserController } from "../src/modules/user/user.controller";
import { AuthController } from "../src/modules/auth/auth.controller";
import { GeoController } from "../src/modules/geo/geo.controller";
import { HealthController } from "../src/modules/health/health.controller";
import type { PrismaService } from "../src/prisma/prisma.service";
import type { WechatAuthClient } from "../src/modules/auth/wechat-auth.client";

/**
 * B 端运营台的鉴权（0007 · `account-and-identity` 的 A2 + `trust-safety` 的 T7）。
 *
 * 覆盖：
 *   1. `POST /auth/login/admin` 的五条路径（运营成功 / 普通账号 403 /
 *      账号不存在 401 **且不建号** / 密码错 401 / 封禁 403）
 *   2. `RolesGuard` 认 `@Public()` —— 类级 `@Roles` 不误伤公开接口
 *   3. 7 个 C 端控制器**类级**限定角色；3 个公开控制器不受限
 *   4. 运营-only 账号调 C 端 → 403；`member` 账号 → 放行
 */

/** B 端登录账号（与 B 端设计稿一致）。 */
const ADMIN_ACCOUNT = "haolin.lin@citybuddy.internal";
/** 演示密码 —— 种子数据用同一个。 */
const ADMIN_PASSWORD = "CityBuddy#Enterprise";

/**
 * 演示密码的真实 scrypt 哈希 —— **测试里现算**，不用硬编码。
 *
 * ⚠️ 硬编码一个固定哈希也行，但那样「密码对不对」这件事就被钉死了 ——
 * 改密码的测试就得连哈希一起改。现算更接近真实路径。
 */
const OPERATOR_PASSWORD_HASH = (() => {
  const salt = randomBytes(16);
  const derived = scryptSync(ADMIN_PASSWORD, salt, 64, {
    N: 16384,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024,
  });
  return [
    "scrypt",
    16384,
    8,
    1,
    salt.toString("base64url"),
    derived.toString("base64url"),
  ].join("$");
})();

const MASTER_KEY = Buffer.from(
  "0123456789abcdef0123456789abcdef",
  "utf8",
).toString("base64");

function userRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "3f1a2b4c-5d6e-4f70-8192-a3b4c5d6e7f8",
    openid: null,
    phone: "encrypted",
    phoneHash: "hash-1",
    nickname: "运营小助手",
    account: ADMIN_ACCOUNT,
    passwordHash: "",
    avatarUrl: null,
    creditScore: 60,
    status: "ACTIVE",
    roles: ["member", "operator"] as string[],
    preferenceTags: [] as string[],
    city: "上海",
    homeCityCode: "310000",
    homeDistrictCode: null,
    bannedUntil: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function makeService(options: { findUniqueImpl?: jest.Mock } = {}) {
  const findUnique =
    options.findUniqueImpl ??
    jest
      .fn()
      .mockResolvedValue(userRow({ passwordHash: OPERATOR_PASSWORD_HASH }));
  const upsert = jest.fn().mockResolvedValue(userRow());
  const sign = jest.fn().mockReturnValue("signed-token");

  const config = {
    get: (key: string) => {
      if (key === "app.jwtSecret") return "test-secret";
      if (key === "app.jwtExpiresIn") return "15m";
      if (key === "app.phoneEncryptionKey") return MASTER_KEY;
      if (key === "app.defaultCityCode") return "310000";
      return undefined;
    },
  } as unknown as ConfigService;

  const prisma = {
    user: { findUnique, upsert },
  } as unknown as PrismaService;

  const wechatAuth = {} as unknown as WechatAuthClient;

  const service = new AuthService(
    { sign } as unknown as JwtService,
    config,
    prisma,
    wechatAuth,
  );

  return { service, findUnique, upsert, sign };
}

/** 取异常里的业务错误码与 HTTP 状态码。 */
function errorShape(error: unknown): { status: number; code: string } {
  const response = (
    error as { getResponse?: () => { code?: string } }
  ).getResponse?.();
  const status = (error as { getStatus?: () => number }).getStatus?.() ?? 0;
  return { status, code: response?.code ?? "" };
}

describe("AuthService —— B 端运营登录", () => {
  it("运营账号：签发带角色的令牌并回传角色", async () => {
    const { service, sign } = makeService();

    const result = await service.loginWithAdmin(ADMIN_ACCOUNT, ADMIN_PASSWORD);

    expect(result.accessToken).toBe("signed-token");
    expect(result.user.roles).toEqual(["member", "operator"]);
    expect(result.user.nickname).toBe("运营小助手");
    // 令牌载荷里必须带上角色 —— 角色判定在服务端，不靠前端解 JWT
    expect(sign).toHaveBeenCalledWith(
      expect.objectContaining({ roles: ["member", "operator"] }),
      expect.anything(),
    );
  });

  it("非运营账号：403 ROLE_REQUIRED，不签发令牌", async () => {
    const { service, sign } = makeService({
      findUniqueImpl: jest
        .fn()
        .mockResolvedValue(
          userRow({ roles: ["member"], passwordHash: OPERATOR_PASSWORD_HASH }),
        ),
    });

    const error = await service
      .loginWithAdmin(ADMIN_ACCOUNT, ADMIN_PASSWORD)
      .catch((e: unknown) => e);

    expect(errorShape(error)).toEqual({ status: 403, code: "ROLE_REQUIRED" });
    expect(sign).not.toHaveBeenCalled();
  });

  it("账号不存在：401 INVALID_CREDENTIALS，且**不建号**", async () => {
    const { service, upsert, sign } = makeService({
      findUniqueImpl: jest.fn().mockResolvedValue(null),
    });

    const error = await service
      .loginWithAdmin("nobody@citybuddy.internal", ADMIN_PASSWORD)
      .catch((e: unknown) => e);

    expect(errorShape(error)).toEqual({
      status: 401,
      code: "INVALID_CREDENTIALS",
    });
    // ⚠️ **绝不建号** —— 否则「知道一个账号 + 一个密码」就等于「能进后台」
    expect(upsert).not.toHaveBeenCalled();
    expect(sign).not.toHaveBeenCalled();
  });

  it("密码错误：401 INVALID_CREDENTIALS", async () => {
    const { service, sign } = makeService();

    const error = await service
      .loginWithAdmin(ADMIN_ACCOUNT, "错误的密码")
      .catch((e: unknown) => e);

    expect(errorShape(error)).toEqual({
      status: 401,
      code: "INVALID_CREDENTIALS",
    });
    expect(sign).not.toHaveBeenCalled();
  });

  it("**不区分**「账号不存在」与「密码错」—— 区分开等于给出枚举工具", async () => {
    const unknown = await makeService({
      findUniqueImpl: jest.fn().mockResolvedValue(null),
    })
      .service.loginWithAdmin("nobody@citybuddy.internal", ADMIN_PASSWORD)
      .catch((e: unknown) => e);
    const wrongPassword = await makeService()
      .service.loginWithAdmin(ADMIN_ACCOUNT, "错误的密码")
      .catch((e: unknown) => e);

    expect(errorShape(unknown).code).toBe(errorShape(wrongPassword).code);
  });

  it("封禁的运营账号：403 USER_BANNED", async () => {
    const { service, sign } = makeService({
      findUniqueImpl: jest
        .fn()
        .mockResolvedValue(
          userRow({ status: "BANNED", passwordHash: OPERATOR_PASSWORD_HASH }),
        ),
    });

    const error = await service
      .loginWithAdmin(ADMIN_ACCOUNT, ADMIN_PASSWORD)
      .catch((e: unknown) => e);

    expect(errorShape(error)).toEqual({ status: 403, code: "USER_BANNED" });
    expect(sign).not.toHaveBeenCalled();
  });
});

/**
 * `RolesGuard` 的元数据读取需要一个「类 + 方法」的组合。
 * 这里用**真实的控制器类** —— 断言的是「这个控制器真的标了角色限定」，
 * 而不是「某个 mock 上贴了个装饰器」。
 */
function contextFor(
  controller: new (...args: never[]) => unknown,
  handler: string,
  roles: string[] | undefined,
) {
  const method = (controller.prototype as Record<string, unknown>)[handler];
  return {
    getHandler: () => method,
    getClass: () => controller,
    switchToHttp: () => ({
      getRequest: () => ({ user: roles === undefined ? undefined : { roles } }),
    }),
  } as never;
}

const guard = new RolesGuard(new Reflector());

/** C 端控制器 —— **类级**限定 `member` / `host`（运营-only 账号进不来）。 */
const C_END_CONTROLLERS: Array<[string, new () => unknown, string]> = [
  ["activity", ActivityController as unknown as new () => unknown, "list"],
  [
    "activity-feedback",
    ActivityFeedbackController as unknown as new () => unknown,
    "submit",
  ],
  [
    "discovery",
    DiscoveryController as unknown as new () => unknown,
    "discover",
  ],
  [
    "emergency-contact",
    EmergencyContactController as unknown as new () => unknown,
    "mine",
  ],
  [
    "enrollment",
    EnrollmentController as unknown as new () => unknown,
    "listMine",
  ],
  ["report", ReportController as unknown as new () => unknown, "submit"],
  ["user", UserController as unknown as new () => unknown, "me"],
];

describe("RolesGuard —— 公开接口先放行", () => {
  it("`@Public()` 的接口不受类级 `@Roles` 影响", () => {
    // 登录端点是 `@Public()`，住在 auth 控制器里
    const ctx = contextFor(
      AuthController as unknown as new () => unknown,
      "loginByAdmin",
      [],
    );
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it("区划列表（建号前就要用）是公开的", () => {
    const ctx = contextFor(
      GeoController as unknown as new () => unknown,
      "districts",
      [],
    );
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it("健康检查是公开的", () => {
    const ctx = contextFor(
      HealthController as unknown as new () => unknown,
      "check",
      [],
    );
    expect(guard.canActivate(ctx)).toBe(true);
  });
});

describe("C 端控制器 —— 运营-only 账号进不去", () => {
  it.each(C_END_CONTROLLERS)(
    "%s：运营-only 账号 → 403 ROLE_REQUIRED",
    (_name, controller, handler) => {
      const ctx = contextFor(controller, handler, ["operator"]);
      expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
      try {
        guard.canActivate(ctx);
      } catch (error) {
        expect(errorShape(error)).toEqual({
          status: 403,
          code: "ROLE_REQUIRED",
        });
      }
    },
  );

  it.each(C_END_CONTROLLERS)(
    "%s：member 账号放行",
    (_name, controller, handler) => {
      const ctx = contextFor(controller, handler, ["member"]);
      expect(guard.canActivate(ctx)).toBe(true);
    },
  );

  it.each(C_END_CONTROLLERS)(
    "%s：member + operator 账号也放行（运营人员可以同时是 C 端用户）",
    (_name, controller, handler) => {
      const ctx = contextFor(controller, handler, ["member", "operator"]);
      expect(guard.canActivate(ctx)).toBe(true);
    },
  );
});

describe("C 端控制器 —— 公开控制器不受角色限定", () => {
  it("auth：登录端点没有类级角色限定", () => {
    // auth 控制器**不能**加类级 @Roles —— 登录端点是 @Public()，
    // 但万一有人加错了，这里要能立刻看出来。
    const ctx = contextFor(
      AuthController as unknown as new () => unknown,
      "loginBySms",
      [],
    );
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it("geo：区划接口没有类级角色限定", () => {
    const ctx = contextFor(
      GeoController as unknown as new () => unknown,
      "districts",
      [],
    );
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it("health：健康检查没有类级角色限定", () => {
    const ctx = contextFor(
      HealthController as unknown as new () => unknown,
      "check",
      [],
    );
    expect(guard.canActivate(ctx)).toBe(true);
  });
});

describe("异常类型", () => {
  it("未授权与无权限是两类不同异常", async () => {
    // B 端登录：陌生手机号 → Unauthorized；角色不够 → Forbidden
    const { service } = makeService({
      findUniqueImpl: jest.fn().mockResolvedValue(null),
    });
    await expect(
      service.loginWithAdmin("13900139000", "123456"),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
