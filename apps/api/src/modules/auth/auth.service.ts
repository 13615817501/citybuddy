import {
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  Logger,
  UnauthorizedException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { Prisma } from "@prisma/client";
import type { User as UserRow } from "@prisma/client";
import type { DurationString } from "../../config/app.config";
import { PrismaService } from "../../prisma/prisma.service";
import { PREFERENCE_TAGS } from "../../common/constants/preference-tags";
import {
  categoriesOfSubTags,
  isPreferenceSubTag,
} from "../../common/constants/preference-sub-tags";
import { divisionByCode } from "../../common/geo/districts";
import { OPERATOR_ROLES } from "../../common/constants/roles";
import { encryptPhone, hashPhone } from "../../common/crypto/phone-crypto";
import { verifyPassword } from "../../common/crypto/password-hash";
import { WechatAuthClient } from "./wechat-auth.client";
import { toUser } from "./user.mapper";
import type { WechatLoginDto } from "./dto/auth.dto";

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

/**
 * 「账号不存在」时用来**对齐耗时**的假哈希。
 *
 * ⚠️ **它的存在只是为了让「账号不存在」和「密码错」走同样的计算量** ——
 * 没有它，攻击者能靠响应时间差枚举出哪些运营账号存在。
 * 它的明文是随机生成的，**不对应任何真实账号**。
 */
const DUMMY_PASSWORD_HASH =
  "scrypt$16384$8$1$vTAPS7oBpx_UZ4WthP0UYQ$O_W2LFleBGwunSQ2tOoAyDLmLT0rV3_MlpP4xwbbSFOeE1ZiCgQHuNnPQN1VmXMToR7p11UP_NCdIX-kG3R5nA";

/** 微信登录的返回值：令牌 + 用户资料。 */
export interface WechatLoginResult extends AuthTokens {
  user: ReturnType<typeof toUser>;
}

/**
 * 账号是否**当前**处于封禁中。
 *
 * ⚠️ **临时封禁会自己到期** —— `bannedUntil` 在未来才算封禁中，
 * 到点自动放行。这条判定与 `jwt.strategy.ts` **必须是同一份口径**：
 * 两处不一致就会出现「令牌能用了、登录还进不去」这种半封禁状态。
 *
 * ⚠️ 之前登录路径只认 `status === "BANNED"`（不看到期时间），
 * 于是「封 1 天」的人**永远登录不回来**，只有运营手动解封才行 ——
 * 到期时间形同虚设。
 */
function isBanned(user: { status: string; bannedUntil: Date | null }): boolean {
  return (
    user.status === "BANNED" &&
    (user.bannedUntil === null || user.bannedUntil.getTime() > Date.now())
  );
}

/**
 * B 端登录的返回值 —— 令牌 + **角色**。
 *
 * ⚠️ 只回三样（id / nickname / roles）：B 端要的是「能不能进后台」，
 * 不是 C 端资料（手机号 / 偏好 / 常住区一律不给）。
 */
export interface AdminLoginResult extends AuthTokens {
  user: {
    id: string;
    nickname: string;
    roles: string[];
  };
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly wechatAuth: WechatAuthClient,
  ) {}

  /**
   * 用手机号验证码换取令牌。
   *
   * **查用户一律按摘要查** —— `users.phone` 存的是密文，
   * 每次加密的密文都不同，拿密文当唯一键会失效（见 design.md D1）。
   */
  async loginWithSms(phone: string, code: string): Promise<AuthTokens> {
    this.assertSmsCode(code);

    const key = this.cryptoKey();
    const phoneHash = hashPhone(phone, key);
    const user = await this.prisma.user.upsert({
      where: { phoneHash },
      update: {},
      create: {
        phone: encryptPhone(phone, key),
        phoneHash,
        nickname: `用户${phone.slice(-4)}`,
      },
    });

    return this.issueTokens(user.id, user.roles);
  }

  /**
   * B 端运营登录 —— **独立于 C 端的登录入口**（`account-and-identity` 的 A2）。
   *
   * 流程（每一步都可能被拒，**拒绝时不签发令牌**）：
   * 1. **按账号查人**（不建号）—— 查不到 = 401；
   * 2. **校验密码** —— 不对 = 401；
   * 3. 角色校验 → 不含 `operator`/`admin` = 403 `ROLE_REQUIRED`；
   * 4. 账号封禁校验 → 403 `USER_BANNED`；
   * 5. 通过 → 签发带角色的令牌，**并回传角色**。
   *
   * ⚠️ **为什么回传 `roles`**：B 端要据此判断能不能进后台。
   * 不能让前端解 JWT 自己判断 —— 那是**客户端裁决**，不是服务端裁决；
   * 真要把关就得在后端查一次角色，等于白做一遍。
   */
  async loginWithAdmin(
    account: string,
    password: string,
  ): Promise<AdminLoginResult> {
    const trimmed = account.trim();
    const user = await this.prisma.user.findUnique({
      where: { account: trimmed },
    });

    // ⚠️ **账号不存在时也跑一次哈希校验**（对着一个固定的假哈希）——
    // 否则「账号不存在」比「密码错」**快得多**（不用算 scrypt），
    // 响应时间差能让攻击者枚举出哪些运营账号存在。
    const passwordOk = await verifyPassword(
      password,
      user?.passwordHash ?? DUMMY_PASSWORD_HASH,
    );

    if (!user || !passwordOk) {
      // ⚠️ **不区分「账号不存在」与「密码错」** —— 区分开等于给出枚举工具。
      throw new UnauthorizedException({
        code: "INVALID_CREDENTIALS",
        message: "账号或密码不正确",
      });
    }

    const roles = Array.isArray(user.roles) ? user.roles : [];
    if (!OPERATOR_ROLES.some((role) => roles.includes(role))) {
      throw new ForbiddenException({
        code: "ROLE_REQUIRED",
        message: "没有访问该资源的权限",
      });
    }

    if (isBanned(user)) {
      throw new ForbiddenException({
        code: "USER_BANNED",
        message: "账号已被封禁",
      });
    }

    return {
      ...this.issueTokens(user.id, roles),
      user: { id: user.id, nickname: user.nickname, roles },
    };
  }

  /**
   * 短信验证码校验。
   *
   * 开发期固定码 `123456`；生产环境**完全不放行**（`NODE_ENV === "production"` 时
   * 条件不成立 → 一律拒绝）。
   */
  private assertSmsCode(code: string): void {
    if (process.env.NODE_ENV !== "production" && code !== "123456") {
      throw new UnauthorizedException({
        code: "INVALID_SMS_CODE",
        message: "验证码错误",
      });
    }
  }

  /**
   * 微信授权登录。
   *
   * **建号与回访用 upsert 的两个分支区分**（design.md D2）：
   * - `create` 分支写全（偏好标签、常住区域、手机号）；
   * - `update` 分支写资料（昵称、头像、手机号），
   *   **并且把本次登录提交的偏好标签与常住区域一并更新**。
   *
   * ⚠️ **为什么 `update` 分支也要写偏好与常住区域**（`0004a` 时不是这样）：
   * 当时的语境是「登录只是换个令牌」，用户不会重新提交偏好；
   * 但 C 端的授权页**每次都带着用户当前的选择**提交 ——
   * 用户改了常住区再授权一次，若 `update` 分支不写，
   * 新值会被**静默丢弃**（系统收下了、没报错、也没生效）。
   * 静默丢弃比报错更糟：用户以为选上了。
   * → 现在两个分支的语义一致：**提交了就写，没提交就保持原值**。
   *
   * 为什么不用「先查后写」：PostgreSQL 上 Prisma 的 upsert 走
   * `INSERT ... ON CONFLICT DO UPDATE`，并发首次建号是原子的；
   * 「先查后写」在两个请求同时到达时会插出两行。
   */
  async loginWithWechat(dto: WechatLoginDto): Promise<WechatLoginResult> {
    // ---- 1. 解析微信身份（失败 → 401 / 503，不建号）
    const openid = await this.wechatAuth.resolveOpenid(dto.code);

    // ---- 2. 校验偏好标签（非法 → 422，不建号）
    //
    // ⚠️ **细分标签优先**：给了 `preferenceSubTags` 就以它为准，
    // 类目由它推导（`preferenceTags` 被忽略）——
    // 两份输入各说各话时，账号上会出现「界面显示勾了『剧本杀』，
    // 但画像里没有 boardgame」这种静默不一致。
    const subTags = this.validateSubTags(dto.preferenceSubTags);
    const preferenceTags =
      subTags !== undefined
        ? categoriesOfSubTags(subTags)
        : this.validatePreferenceTags(dto.preferenceTags);

    // ---- 3. 校验常住区域（非法 → 422，不建号）
    const region = this.resolveRegion(dto.homeCityCode, dto.homeDistrictCode);

    // ---- 4. 手机号：密文 + 摘要（同一手机号只对应一个账号）
    const key = this.cryptoKey();
    const phone = dto.phone ? encryptPhone(dto.phone, key) : undefined;
    const phoneHash = dto.phone ? hashPhone(dto.phone, key) : undefined;

    // ---- 5. 建号 / 回访
    let user: UserRow;
    try {
      user = await this.prisma.user.upsert({
        where: { openid },
        update: {
          ...(dto.nickname !== undefined ? { nickname: dto.nickname } : {}),
          ...(dto.avatarUrl !== undefined ? { avatarUrl: dto.avatarUrl } : {}),
          ...(phone !== undefined ? { phone, phoneHash } : {}),
          // ⚠️ **「没提交」与「提交了空」要分得开** ——
          // 用 `!== undefined` 判断是否提交，`preferenceTags: []` = 用户明确要清空偏好。
          // 用 `preferenceTags.length > 0` 判断会让「清空」变成「不提交」，
          // 那又是一次静默丢弃（正是本次要消灭的那类行为）。
          //
          // ⚠️ 给了**细分标签**就以它为准（类目由它推导）；
          // 只给了类目（老客户端）就把细分标签**清空** —— 否则两者会不一致
          // （账号里存着旧的细分标签，但类目已经变了，界面回显会撒谎）。
          ...(dto.preferenceSubTags !== undefined
            ? { preferenceTags, preferenceSubTags: subTags ?? [] }
            : dto.preferenceTags !== undefined
              ? { preferenceTags, preferenceSubTags: [] }
              : {}),
          // 区域同理：只写**本次提交了**的那部分。
          // 提交了区域 → 连同它所属的城市一起写（区域能推出城市）；
          // 只提交城市 → 只写城市，区域保持原值。
          ...(dto.homeDistrictCode !== undefined
            ? {
                homeDistrictCode: region.districtCode,
                homeCityCode: region.cityCode,
                city: region.cityName,
              }
            : {}),
          ...(dto.homeCityCode !== undefined &&
          dto.homeDistrictCode === undefined
            ? { homeCityCode: region.cityCode, city: region.cityName }
            : {}),
        },
        create: {
          openid,
          nickname: dto.nickname ?? `用户${openid.slice(-4)}`,
          avatarUrl: dto.avatarUrl ?? null,
          phone: phone ?? null,
          phoneHash: phoneHash ?? null,
          preferenceTags,
          preferenceSubTags: subTags ?? [],
          homeCityCode: region.cityCode,
          homeDistrictCode: region.districtCode,
          city: region.cityName,
        },
      });
    } catch (error) {
      // 手机号已被别的账号占用 → 摘要唯一索引冲突。
      // 不吞异常，也不把它变成 500。
      if (isPhoneHashConflict(error)) {
        throw new UnprocessableEntityException({
          code: "PHONE_IN_USE",
          message: "手机号已被使用",
        });
      }
      throw error;
    }

    // ---- 6. 封禁账号不签发令牌
    if (isBanned(user)) {
      throw new ForbiddenException({
        code: "USER_BANNED",
        message: "账号已被封禁",
      });
    }

    const tokens = this.issueTokens(user.id, user.roles);
    return { ...tokens, user: toUser(user) };
  }

  /**
   * 偏好标签校验 —— 只接受共享契约约定的有限集合。
   *
   * **非法取值拒绝登录，而不是静默丢弃**：这里的输入是用户明确勾选的，
   * 丢弃会让人以为选上了（对比 0003：那里的输入是 AI 猜的，才适合丢弃 + 告警）。
   */
  private validatePreferenceTags(tags: string[] | undefined): string[] {
    if (!tags || tags.length === 0) return [];
    const allowed = new Set<string>(PREFERENCE_TAGS);
    for (const tag of tags) {
      if (!allowed.has(tag)) {
        throw new UnprocessableEntityException({
          code: "VALIDATION_ERROR",
          message: `偏好标签不合法：${tag}`,
        });
      }
    }
    return [...new Set(tags)];
  }

  /**
   * 偏好**细分标签**校验 —— 只接受约定的 13 个（C01 设计稿那批）。
   *
   * **拒绝而不是静默丢弃**：用户明确勾选的东西被丢掉会让人以为选上了。
   */
  private validateSubTags(subTags: string[] | undefined): string[] | undefined {
    if (subTags === undefined) return undefined;
    for (const tag of subTags) {
      if (!isPreferenceSubTag(tag)) {
        throw new UnprocessableEntityException({
          code: "PREFERENCE_SUB_TAG_INVALID",
          message: `偏好细分标签不合法：${tag}`,
        });
      }
    }
    return [...new Set(subTags)];
  }

  /**
   * 常住区域解析 —— 编码必须在行政区划字典里。
   *
   * - 只提交了区 → 从区推导它所属的城市（字典里有 `cityCode`）；
   * - 什么都没提交 → 取平台的默认城市（与 0003 的城市兜底口径一致）。
   */
  private resolveRegion(
    cityCode: string | undefined,
    districtCode: string | undefined,
  ): {
    cityCode: string | null;
    districtCode: string | null;
    cityName: string | null;
  } {
    const district = districtCode ? divisionByCode(districtCode) : undefined;
    if (districtCode && !district) {
      throw new UnprocessableEntityException({
        code: "VALIDATION_ERROR",
        message: "常住区域无法识别",
      });
    }

    const city = cityCode ? divisionByCode(cityCode) : undefined;
    if (cityCode && !city) {
      throw new UnprocessableEntityException({
        code: "VALIDATION_ERROR",
        message: "常住城市无法识别",
      });
    }

    const resolvedCityCode =
      city?.code ??
      district?.cityCode ??
      this.config.get<string>("app.defaultCityCode", "310000");
    const resolvedCityName =
      city?.name ??
      (district?.cityCode
        ? (divisionByCode(district.cityCode)?.name ?? null)
        : null) ??
      divisionByCode(resolvedCityCode)?.name ??
      null;

    return {
      cityCode: resolvedCityCode,
      districtCode: district?.code ?? null,
      cityName: resolvedCityName,
    };
  }

  /**
   * 手机号加密主密钥。
   *
   * `envSchema` 已经挡了一道（缺失即启动失败）—— 这里是兜底，
   * 说明配置绕过了校验（比如单测里手动构造了 ConfigService）。
   */
  private cryptoKey(): string {
    const key = this.config.get<string>("app.phoneEncryptionKey", "");
    if (!key) {
      this.logger.error("PHONE_ENCRYPTION_KEY 未配置");
      throw new InternalServerErrorException({
        code: "INTERNAL_ERROR",
        message: "服务暂时不可用，请稍后重试",
      });
    }
    return key;
  }

  private issueTokens(userId: string, roles: string[]): AuthTokens {
    const secret = this.config.get<string>("app.jwtSecret", "");
    const expiresIn = this.config.get<string>(
      "app.jwtExpiresIn",
      "15m",
    ) as DurationString;

    const accessToken = this.jwt.sign(
      { sub: userId, roles },
      { secret, expiresIn },
    );
    const refreshToken = this.jwt.sign(
      { sub: userId, typ: "refresh" },
      { secret: `${secret}:refresh`, expiresIn: "7d" as DurationString },
    );

    return { accessToken, refreshToken, expiresIn: 900 };
  }
}

/**
 * 判断异常是不是「手机号摘要唯一索引冲突」。
 *
 * Prisma 的 P2002 里 `meta.target` 是出问题的列名。
 * **只认 `phone_hash`** —— `openid` 的冲突是并发首次建号，
 * 由 upsert 自身的 ON CONFLICT 处理，不该走到这里。
 */
function isPhoneHashConflict(error: unknown): boolean {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  ) {
    const target = error.meta?.target;
    const fields = Array.isArray(target)
      ? target.join(",")
      : String(target ?? "");
    return fields.includes("phone_hash");
  }
  return false;
}
