import {
  ForbiddenException,
  UnprocessableEntityException,
} from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import type { JwtService } from "@nestjs/jwt";
import { Prisma } from "@prisma/client";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { AuthService } from "../src/modules/auth/auth.service";
import { WechatLoginDto } from "../src/modules/auth/dto/auth.dto";
import type { PrismaService } from "../src/prisma/prisma.service";
import type { WechatAuthClient } from "../src/modules/auth/wechat-auth.client";

/**
 * AuthService 的单测。
 *
 * 覆盖：
 *   · 4.3 建号写全 / 回访只更新资料（**偏好与常住区域不被清空**）
 *   · 4.4 封禁账号不签发令牌
 *   · 4.5 手机号归属冲突 → 422，不吞异常
 *   · 4.6 请求 DTO 的字段校验
 *   · 4.8 非法偏好标签 / 非法区域编码 → 拒绝登录且**不创建账号**
 */

const MASTER_KEY = Buffer.from(
  "0123456789abcdef0123456789abcdef",
  "utf8",
).toString("base64");

interface Harness {
  service: AuthService;
  upsert: jest.Mock;
  resolveOpenid: jest.Mock;
  sign: jest.Mock;
}

function userRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "3f1a2b4c-5d6e-4f70-8192-a3b4c5d6e7f8",
    openid: "openid-1",
    phone: null,
    phoneHash: null,
    nickname: "阿搭",
    avatarUrl: null,
    creditScore: 60,
    status: "ACTIVE",
    roles: ["member"],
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

function makeService(
  options: {
    openid?: string;
    upsertImpl?: jest.Mock;
    defaultCityCode?: string;
  } = {},
): Harness {
  const upsert = options.upsertImpl ?? jest.fn().mockResolvedValue(userRow());
  const resolveOpenid = jest
    .fn()
    .mockResolvedValue(options.openid ?? "openid-1");
  const sign = jest.fn().mockReturnValue("signed-token");

  const config = {
    get: (key: string) => {
      if (key === "app.jwtSecret") return "test-secret";
      if (key === "app.jwtExpiresIn") return "15m";
      if (key === "app.phoneEncryptionKey") return MASTER_KEY;
      if (key === "app.defaultCityCode")
        return options.defaultCityCode ?? "310000";
      return undefined;
    },
  } as unknown as ConfigService;

  const prisma = {
    user: { upsert },
  } as unknown as PrismaService;

  const wechatAuth = {
    resolveOpenid,
  } as unknown as WechatAuthClient;

  const service = new AuthService(
    { sign } as unknown as JwtService,
    config,
    prisma,
    wechatAuth,
  );

  return { service, upsert, resolveOpenid, sign };
}

describe("AuthService —— 微信登录：建号写全", () => {
  it("首次建号把偏好标签、常住区域、手机号一次写全", async () => {
    const { service, upsert } = makeService();

    await service.loginWithWechat({
      code: "dev-1",
      nickname: "阿搭",
      phone: "13800138000",
      preferenceTags: ["sports", "food"],
      homeCityCode: "310000",
      homeDistrictCode: "310115",
    } as WechatLoginDto);

    const args = upsert.mock.calls[0][0];
    expect(args.where).toEqual({ openid: "openid-1" });
    expect(args.create.preferenceTags).toEqual(["sports", "food"]);
    expect(args.create.homeCityCode).toBe("310000");
    expect(args.create.homeDistrictCode).toBe("310115");
    expect(args.create.city).toBe("上海");
    expect(args.create.nickname).toBe("阿搭");
  });

  it("建号时手机号存的是密文 + 摘要，不是明文", async () => {
    const { service, upsert } = makeService();

    await service.loginWithWechat({
      code: "dev-1",
      phone: "13800138000",
    } as WechatLoginDto);

    const create = upsert.mock.calls[0][0].create;
    expect(create.phone.startsWith("v1.")).toBe(true);
    expect(create.phone).not.toContain("13800138000");
    expect(create.phoneHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("回访登录**提交了**偏好与常住区域 → update 分支要写它们（不再是静默丢弃）", async () => {
    const { service, upsert } = makeService();

    await service.loginWithWechat({
      code: "dev-1",
      nickname: "改了昵称",
      preferenceTags: ["sports"],
      homeCityCode: "310000",
      homeDistrictCode: "310115",
    } as WechatLoginDto);

    const update = upsert.mock.calls[0][0].update;
    expect(update.preferenceTags).toEqual(["sports"]);
    expect(update.homeCityCode).toBe("310000");
    expect(update.homeDistrictCode).toBe("310115");
    expect(update.city).toBe("上海");
    // 资料照旧
    expect(update.nickname).toBe("改了昵称");
  });

  it("回访登录**没提交**偏好与常住区域 → update 分支不碰它们（保持原值）", async () => {
    const { service, upsert } = makeService();

    await service.loginWithWechat({
      code: "dev-1",
      nickname: "改了昵称",
    } as WechatLoginDto);

    const update = upsert.mock.calls[0][0].update;
    expect(update.preferenceTags).toBeUndefined();
    expect(update.homeCityCode).toBeUndefined();
    expect(update.homeDistrictCode).toBeUndefined();
    expect(update.city).toBeUndefined();
  });

  it("回访登录提交**空数组** → update 分支写空数组（用户明确要清空偏好）", async () => {
    const { service, upsert } = makeService();

    await service.loginWithWechat({
      code: "dev-1",
      preferenceTags: [],
    } as WechatLoginDto);

    const update = upsert.mock.calls[0][0].update;
    // ⚠️ 不是 undefined —— undefined 是「不提交」，空数组是「清空」
    expect(update.preferenceTags).toEqual([]);
  });

  it("提交**细分标签** → 存细分标签，类目由它推导（两份输入不许各说各话）", async () => {
    const { service, upsert } = makeService();

    await service.loginWithWechat({
      code: "dev-1",
      // ⚠️ 同次提交的 preferenceTags 是**错的**（服务端不采信细分标签以外的输入）
      preferenceTags: ["music"],
      preferenceSubTags: ["羽毛球搭子", "剧本杀/重策桌游"],
    } as WechatLoginDto);

    const args = upsert.mock.calls[0][0];
    // 类目 = 由细分标签推导：羽毛球搭子→sports、剧本杀→boardgame
    expect(args.create.preferenceTags).toEqual(["sports", "boardgame"]);
    expect(args.create.preferenceSubTags).toEqual([
      "羽毛球搭子",
      "剧本杀/重策桌游",
    ]);
  });

  it("只提交类目 → 细分标签被**清空**（否则两者不一致，界面回显会撒谎）", async () => {
    const { service, upsert } = makeService();

    await service.loginWithWechat({
      code: "dev-1",
      preferenceTags: ["sports"],
    } as WechatLoginDto);

    expect(upsert.mock.calls[0][0].update.preferenceSubTags).toEqual([]);
  });

  it("非类别的细分标签**不产出类目**（不污染画像语义）", async () => {
    const { service, upsert } = makeService();

    await service.loginWithWechat({
      code: "dev-1",
      preferenceSubTags: ["新手包容/友好", "AA制透明"],
    } as WechatLoginDto);

    const args = upsert.mock.calls[0][0];
    expect(args.create.preferenceTags).toEqual([]);
    expect(args.create.preferenceSubTags).toEqual([
      "新手包容/友好",
      "AA制透明",
    ]);
  });

  it("非法细分标签 → 422 PREFERENCE_SUB_TAG_INVALID（拒绝，不静默丢弃）", async () => {
    const { service, upsert } = makeService();

    await expect(
      service.loginWithWechat({
        code: "dev-1",
        preferenceSubTags: ["不存在的标签"],
      } as WechatLoginDto),
    ).rejects.toThrow(UnprocessableEntityException);
    expect(upsert).not.toHaveBeenCalled();
  });

  it("回访没提交手机号时，update 分支连 phone 都不碰", async () => {
    const { service, upsert } = makeService();

    await service.loginWithWechat({ code: "dev-1" } as WechatLoginDto);

    const update = upsert.mock.calls[0][0].update;
    expect(update.phone).toBeUndefined();
    expect(update.phoneHash).toBeUndefined();
  });

  it("回访提交了手机号 → update 分支写新密文", async () => {
    const { service, upsert } = makeService();

    await service.loginWithWechat({
      code: "dev-1",
      phone: "13900139000",
    } as WechatLoginDto);

    const update = upsert.mock.calls[0][0].update;
    expect(update.phone.startsWith("v1.")).toBe(true);
    expect(update.phoneHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("偏好标签去重", async () => {
    const { service, upsert } = makeService();

    await service.loginWithWechat({
      code: "dev-1",
      preferenceTags: ["sports", "sports", "food"],
    } as WechatLoginDto);

    expect(upsert.mock.calls[0][0].create.preferenceTags).toEqual([
      "sports",
      "food",
    ]);
  });
});

describe("AuthService —— 微信登录：常住区域", () => {
  it("只提交了区 → 城市从区推导", async () => {
    const { service, upsert } = makeService();

    await service.loginWithWechat({
      code: "dev-1",
      homeDistrictCode: "310115",
    } as WechatLoginDto);

    const create = upsert.mock.calls[0][0].create;
    expect(create.homeDistrictCode).toBe("310115");
    expect(create.homeCityCode).toBe("310000");
  });

  it("什么都没提交 → 取平台的默认城市", async () => {
    const { service, upsert } = makeService();

    await service.loginWithWechat({ code: "dev-1" } as WechatLoginDto);

    const create = upsert.mock.calls[0][0].create;
    expect(create.homeCityCode).toBe("310000");
    expect(create.homeDistrictCode).toBeNull();
  });

  it("非法区域编码 → 422 且**不创建账号**", async () => {
    const { service, upsert } = makeService();

    await expect(
      service.loginWithWechat({
        code: "dev-1",
        homeDistrictCode: "999999",
      } as WechatLoginDto),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);

    expect(upsert).not.toHaveBeenCalled();
  });

  it("非法城市编码 → 422 且不创建账号", async () => {
    const { service, upsert } = makeService();

    await expect(
      service.loginWithWechat({
        code: "dev-1",
        homeCityCode: "999999",
      } as WechatLoginDto),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);

    expect(upsert).not.toHaveBeenCalled();
  });
});

describe("AuthService —— 微信登录：非法偏好标签", () => {
  it("非法偏好标签 → 422 且不创建账号", async () => {
    const { service, upsert } = makeService();

    await expect(
      service.loginWithWechat({
        code: "dev-1",
        preferenceTags: ["极限飞盘"],
      } as WechatLoginDto),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);

    expect(upsert).not.toHaveBeenCalled();
  });
});

describe("AuthService —— 微信登录：封禁与冲突", () => {
  it("封禁账号 → 403 USER_BANNED，且不签发令牌", async () => {
    const { service, sign } = makeService({
      upsertImpl: jest.fn().mockResolvedValue(userRow({ status: "BANNED" })),
    });

    await expect(
      service.loginWithWechat({ code: "dev-1" } as WechatLoginDto),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(sign).not.toHaveBeenCalled();
  });

  it("手机号归属冲突 → 422 PHONE_IN_USE，不变成 500", async () => {
    const conflict = new Prisma.PrismaClientKnownRequestError("Unique", {
      code: "P2002",
      clientVersion: "test",
      meta: { target: ["phone_hash"] },
    });
    const { service } = makeService({
      upsertImpl: jest.fn().mockRejectedValue(conflict),
    });

    await expect(
      service.loginWithWechat({
        code: "dev-1",
        phone: "13800138000",
      } as WechatLoginDto),
    ).rejects.toMatchObject({ response: { code: "PHONE_IN_USE" } });
  });

  it("别的唯一约束冲突照常抛出（不误吞）", async () => {
    const conflict = new Prisma.PrismaClientKnownRequestError("Unique", {
      code: "P2002",
      clientVersion: "test",
      meta: { target: ["openid"] },
    });
    const { service } = makeService({
      upsertImpl: jest.fn().mockRejectedValue(conflict),
    });

    await expect(
      service.loginWithWechat({ code: "dev-1" } as WechatLoginDto),
    ).rejects.toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
  });

  it("非唯一约束的异常照常抛出", async () => {
    const { service } = makeService({
      upsertImpl: jest.fn().mockRejectedValue(new Error("连接断了")),
    });
    await expect(
      service.loginWithWechat({ code: "dev-1" } as WechatLoginDto),
    ).rejects.toThrow("连接断了");
  });
});

describe("AuthService —— 微信登录：返回值", () => {
  it("返回令牌 + 用户资料（含偏好与常住区域）", async () => {
    const { service } = makeService({
      upsertImpl: jest.fn().mockResolvedValue(
        userRow({
          preferenceTags: ["sports"],
          homeCityCode: "310000",
          homeDistrictCode: "310115",
          city: "上海",
          roles: ["member"],
        }),
      ),
    });

    const result = await service.loginWithWechat({
      code: "dev-1",
    } as WechatLoginDto);

    expect(result.accessToken).toBe("signed-token");
    expect(result.refreshToken).toBe("signed-token");
    expect(result.expiresIn).toBe(900);
    expect(result.user.preferenceTags).toEqual(["sports"]);
    expect(result.user.cityCode).toBe("310000");
    expect(result.user.districtCode).toBe("310115");
    // 区中文名由字典解析出来
    expect(result.user.district).toBe("浦东");
    expect(result.user.roles).toEqual(["member"]);
  });

  it("令牌里的 roles 是签发时的快照", async () => {
    const { service, sign } = makeService({
      upsertImpl: jest.fn().mockResolvedValue(userRow({ roles: ["member"] })),
    });

    await service.loginWithWechat({ code: "dev-1" } as WechatLoginDto);

    expect(sign).toHaveBeenCalledWith(
      expect.objectContaining({ sub: expect.any(String), roles: ["member"] }),
      expect.anything(),
    );
  });
});

describe("AuthService —— 短信登录按摘要查", () => {
  it("查用户用 phoneHash，不再用明文 phone（phone 已不是唯一键）", async () => {
    const { service, upsert } = makeService();

    await service.loginWithSms("13800138000", "123456");

    const args = upsert.mock.calls[0][0];
    expect(args.where).toEqual({
      phoneHash: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    expect(args.where.phone).toBeUndefined();
    expect(args.create.phone.startsWith("v1.")).toBe(true);
    expect(args.create.phoneHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("验证码错误 → 401，不建号", async () => {
    const { service, upsert } = makeService();
    await expect(
      service.loginWithSms("13800138000", "000000"),
    ).rejects.toMatchObject({ response: { code: "INVALID_SMS_CODE" } });
    expect(upsert).not.toHaveBeenCalled();
  });
});

describe("WechatLoginDto —— 字段校验", () => {
  it("偏好标签不在约定集合内 → 校验失败", async () => {
    const dto = plainToInstance(WechatLoginDto, {
      code: "dev-1",
      preferenceTags: ["极限飞盘"],
    });
    const errors = await validate(dto);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].property).toBe("preferenceTags");
  });

  it("偏好标签在约定集合内 → 校验通过", async () => {
    const dto = plainToInstance(WechatLoginDto, {
      code: "dev-1",
      preferenceTags: ["sports", "food"],
    });
    expect(await validate(dto)).toHaveLength(0);
  });

  it("区域编码不是 6 位 → 校验失败", async () => {
    const dto = plainToInstance(WechatLoginDto, {
      code: "dev-1",
      homeCityCode: "3100",
    });
    expect((await validate(dto)).length).toBeGreaterThan(0);
  });

  it("手机号格式不对 → 校验失败", async () => {
    const dto = plainToInstance(WechatLoginDto, {
      code: "dev-1",
      phone: "12345",
    });
    expect((await validate(dto)).length).toBeGreaterThan(0);
  });

  it("只给 code 也合法（其余都可选）", async () => {
    const dto = plainToInstance(WechatLoginDto, { code: "dev-1" });
    expect(await validate(dto)).toHaveLength(0);
  });
});
