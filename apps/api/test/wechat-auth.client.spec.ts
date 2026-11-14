import {
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import { WechatAuthClient } from "../src/modules/auth/wechat-auth.client";

/**
 * WechatAuthClient 的单测。
 *
 * 覆盖两件事：
 *   · 4.1 微信 errcode → 本项目错误码的映射（401 凭证错 / 503 服务不可用）；
 *   · 4.2 开发期固定码放行，**以及生产环境必须不放行**。
 */

function makeClient(
  options: {
    nodeEnv?: string;
    devCode?: string;
    appId?: string;
    secret?: string;
  } = {},
): WechatAuthClient {
  const values: Record<string, unknown> = {
    "app.nodeEnv": options.nodeEnv ?? "development",
    "app.wechatDevCode": options.devCode ?? "",
    "app.wechatAppId": options.appId ?? "wx-test",
    "app.wechatAppSecret": options.secret ?? "secret-test",
    "app.wechatApiTimeoutMs": 3000,
  };
  const config = {
    get: (key: string) => values[key],
  } as unknown as ConfigService;
  return new WechatAuthClient(config);
}

let fetchMock: jest.Mock;
const originalFetch = global.fetch;

beforeEach(() => {
  fetchMock = jest.fn();
  global.fetch = fetchMock as unknown as typeof fetch;
});

afterEach(() => {
  global.fetch = originalFetch;
});

describe("WechatAuthClient —— code2session 错误映射", () => {
  it("40029（invalid code）→ 401 WECHAT_AUTH_FAILED", async () => {
    fetchMock.mockResolvedValue({
      status: 200,
      json: async () => ({ errcode: 40029, errmsg: "invalid code" }),
    });
    const client = makeClient();

    await expect(client.resolveOpenid("bad-code")).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(client.resolveOpenid("bad-code")).rejects.toMatchObject({
      response: { code: "WECHAT_AUTH_FAILED" },
    });
  });

  it("40163（code been used）→ 401", async () => {
    fetchMock.mockResolvedValue({
      status: 200,
      json: async () => ({ errcode: 40163, errmsg: "code been used" }),
    });
    const client = makeClient();
    await expect(client.resolveOpenid("used-code")).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it("45011（API 频率限制）→ 401", async () => {
    fetchMock.mockResolvedValue({
      status: 200,
      json: async () => ({ errcode: 45011, errmsg: "api freq out of limit" }),
    });
    const client = makeClient();
    await expect(client.resolveOpenid("frequent")).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it("-1（系统繁忙）→ 503，不是 401", async () => {
    fetchMock.mockResolvedValue({
      status: 200,
      json: async () => ({ errcode: -1, errmsg: "system error" }),
    });
    const client = makeClient();
    await expect(client.resolveOpenid("x")).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it("网络失败 / 超时 → 503", async () => {
    fetchMock.mockRejectedValue(new Error("fetch failed"));
    const client = makeClient();
    await expect(client.resolveOpenid("x")).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it("上游返回非 JSON → 503", async () => {
    fetchMock.mockResolvedValue({
      status: 502,
      json: async () => {
        throw new Error("not json");
      },
    });
    const client = makeClient();
    await expect(client.resolveOpenid("x")).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it("没配 AppID / Secret → 503（配置问题，不是凭证错）", async () => {
    const client = makeClient({ appId: "", secret: "" });
    await expect(client.resolveOpenid("x")).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("上游的原始 errmsg 不回传给客户端", async () => {
    fetchMock.mockResolvedValue({
      status: 200,
      json: async () => ({
        errcode: 40029,
        errmsg: "invalid code, rid: 1234567890",
      }),
    });
    const client = makeClient();

    try {
      await client.resolveOpenid("bad-code");
      throw new Error("本该抛异常");
    } catch (error) {
      const payload = JSON.stringify(
        (error as UnauthorizedException).getResponse(),
      );
      expect(payload).not.toContain("rid: 1234567890");
      expect(payload).not.toContain("invalid code");
      expect(payload).toContain("WECHAT_AUTH_FAILED");
    }
  });

  it("正常返回时取 openid，且不把 session_key 交出去", async () => {
    fetchMock.mockResolvedValue({
      status: 200,
      json: async () => ({ openid: "o-real-openid", session_key: "sk-secret" }),
    });
    const client = makeClient();
    const openid = await client.resolveOpenid("good-code");
    expect(openid).toBe("o-real-openid");
  });
});

describe("WechatAuthClient —— 开发期固定码放行", () => {
  it("非生产环境 + code 以 WECHAT_DEV_CODE 开头 → 放行，不调微信", async () => {
    const client = makeClient({ devCode: "dev" });
    const openid = await client.resolveOpenid("dev-anything");
    expect(openid.startsWith("dev-openid-")).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("同一个 code 永远映射到同一个 openid（回访登录才成立）", async () => {
    const client = makeClient({ devCode: "dev" });
    const a = await client.resolveOpenid("dev-same");
    const b = await client.resolveOpenid("dev-same");
    expect(a).toBe(b);
  });

  it("不同的 code 映射到不同的 openid（能造出多个身份）", async () => {
    const client = makeClient({ devCode: "dev" });
    const a = await client.resolveOpenid("dev-one");
    const b = await client.resolveOpenid("dev-two");
    expect(a).not.toBe(b);
  });

  it("生产环境完全忽略 WECHAT_DEV_CODE —— 不放行", async () => {
    fetchMock.mockResolvedValue({
      status: 200,
      json: async () => ({ openid: "o-real-openid" }),
    });
    const client = makeClient({ devCode: "dev", nodeEnv: "production" });

    expect(client.isDevCode("dev-anything")).toBe(false);
    const openid = await client.resolveOpenid("dev-anything");
    // 走了真微信路径
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(openid).toBe("o-real-openid");
  });

  it("WECHAT_DEV_CODE 为空 → 不放行（默认是关）", async () => {
    fetchMock.mockResolvedValue({
      status: 200,
      json: async () => ({ openid: "o-real-openid" }),
    });
    const client = makeClient({ devCode: "" });
    expect(client.isDevCode("anything")).toBe(false);
    await client.resolveOpenid("anything");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("code 不匹配前缀 → 不放行", async () => {
    fetchMock.mockResolvedValue({
      status: 200,
      json: async () => ({ openid: "o-real-openid" }),
    });
    const client = makeClient({ devCode: "dev" });
    expect(client.isDevCode("prod-code")).toBe(false);
  });
});
