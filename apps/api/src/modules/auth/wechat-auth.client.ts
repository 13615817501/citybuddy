import {
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHash } from "node:crypto";

const WECHAT_CODE2SESSION_URL = "https://api.weixin.qq.com/sns/jscode2session";

/**
 * 微信的 errcode 里，**这些是「凭证不对」**（401），
 * 其余（`-1` 系统繁忙、网络错误、超时）都算**服务不可用**（503）。
 *
 * 为什么要分清：401 会引导用户「重新授权」，503 引导用户「稍后再试」——
 * 混在一起会让用户在微信服务抖动时被反复要求重新授权。
 */
const AUTH_ERROR_CODES = new Set([40029, 40163, 45011]);

/** 微信会话。`sessionKey` 是会话密钥 —— **不落库、不返回**。 */
export interface WechatSession {
  openid: string;
  sessionKey: string;
}

@Injectable()
export class WechatAuthClient {
  private readonly logger = new Logger(WechatAuthClient.name);

  constructor(private readonly config: ConfigService) {}

  /**
   * 开发期放行判定。
   *
   * 规则：**非生产环境** 且 `WECHAT_DEV_CODE` 非空 且 code 以它开头。
   *
   * - 生产环境**完全忽略**这个变量 —— 放行开关在生产是死的；
   * - 用**前缀**而不是全等，是为了让测试能造出多个身份
   *   （同一个 code ⇒ 同一个身份，不同 code ⇒ 不同身份）；
   * - 默认值是「关」（`WECHAT_DEV_CODE` 为空 ⇒ 不放行），
   *   这样「忘了配」不会变成「生产环境随便登录」。
   */
  isDevCode(code: string): boolean {
    if (this.nodeEnv() === "production") return false;
    const prefix = this.config.get<string>("app.wechatDevCode", "");
    return prefix.length > 0 && code.startsWith(prefix);
  }

  /**
   * 把授权凭证解析成微信身份（openid）。
   *
   * 开发期固定码 → 从 code 派生一个**确定性**的 openid：
   * 同一个 code 永远映射到同一条记录（这样「回访登录」才成立），
   * 不同 code 映射到不同记录。
   */
  async resolveOpenid(code: string): Promise<string> {
    if (this.isDevCode(code)) {
      const digest = createHash("sha256").update(code).digest("hex");
      return `dev-openid-${digest.slice(0, 16)}`;
    }
    const session = await this.code2session(code);
    return session.openid;
  }

  private async code2session(code: string): Promise<WechatSession> {
    const appId = this.config.get<string>("app.wechatAppId", "");
    const secret = this.config.get<string>("app.wechatAppSecret", "");
    if (!appId || !secret) {
      // 没配凭证是**配置问题**，不是用户凭证错 —— 所以是 503 不是 401。
      this.logger.error("微信授权未配置 WECHAT_APP_ID / WECHAT_APP_SECRET");
      throw new ServiceUnavailableException({
        code: "WECHAT_SERVICE_UNAVAILABLE",
        message: "微信授权服务未配置",
      });
    }

    const url = new URL(WECHAT_CODE2SESSION_URL);
    url.searchParams.set("appid", appId);
    url.searchParams.set("secret", secret);
    url.searchParams.set("js_code", code);
    url.searchParams.set("grant_type", "authorization_code");

    let response: Response;
    try {
      response = await fetch(url, {
        signal: AbortSignal.timeout(this.timeoutMs()),
      });
    } catch (error) {
      this.logger.error(
        `code2session 请求失败：${error instanceof Error ? error.message : String(error)}`,
      );
      throw new ServiceUnavailableException({
        code: "WECHAT_SERVICE_UNAVAILABLE",
        message: "微信授权服务不可用",
      });
    }

    let payload: {
      openid?: string;
      session_key?: string;
      errcode?: number;
      errmsg?: string;
    };
    try {
      payload = (await response.json()) as typeof payload;
    } catch {
      this.logger.error(`code2session 返回非 JSON，status=${response.status}`);
      throw new ServiceUnavailableException({
        code: "WECHAT_SERVICE_UNAVAILABLE",
        message: "微信授权服务不可用",
      });
    }

    if (typeof payload.errcode === "number" && payload.errcode !== 0) {
      // 微信的原始 errmsg **只进服务端日志**，不回传给客户端。
      this.logger.warn(
        `code2session 失败 errcode=${payload.errcode} errmsg=${payload.errmsg}`,
      );
      if (AUTH_ERROR_CODES.has(payload.errcode)) {
        throw new UnauthorizedException({
          code: "WECHAT_AUTH_FAILED",
          message: "微信授权失败，请重新授权",
        });
      }
      throw new ServiceUnavailableException({
        code: "WECHAT_SERVICE_UNAVAILABLE",
        message: "微信授权服务不可用",
      });
    }

    if (!payload.openid) {
      this.logger.error("code2session 未返回 openid");
      throw new ServiceUnavailableException({
        code: "WECHAT_SERVICE_UNAVAILABLE",
        message: "微信授权服务返回异常",
      });
    }

    return { openid: payload.openid, sessionKey: payload.session_key ?? "" };
  }

  private nodeEnv(): string {
    return this.config.get<string>("app.nodeEnv", "development");
  }

  private timeoutMs(): number {
    return this.config.get<number>("app.wechatApiTimeoutMs", 3000);
  }
}
