import { registerAs } from "@nestjs/config";
import { z } from "zod";

/**
 * 手机号加密主密钥：base64 编码，解码后至少 32 字节。
 * 用 refine 而不是 min(1)：长度够但不是 base64、或 base64 但解出来太短，都要挡住。
 */
const base64Key32 = z
  .string()
  .refine(
    (value) => Buffer.from(value, "base64").length >= 32,
    "必须是 base64 编码且解码后至少 32 字节",
  );

/**
 * 环境变量校验 schema —— 配置缺失时启动即失败，而不是运行中报错。
 */
export const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  API_PORT: z.coerce.number().int().positive().default(3000),
  API_PREFIX: z.string().default("/api/v1"),
  /// 默认城市（行政区划代码）—— 用户没识别到城市、也没有常住城市时用它兜底
  DEFAULT_CITY_CODE: z.string().length(6).default("310000"),
  API_CORS_ORIGINS: z
    .string()
    .default("http://localhost:5173")
    .transform((v) =>
      v
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  JWT_SECRET: z.string().min(16, "JWT_SECRET 至少 16 位"),
  JWT_EXPIRES_IN: z.string().default("15m"),
  /**
   * 手机号加密主密钥（base64 编码，解码后 ≥ 32 字节）。
   * **必填且缺失即启动失败** —— 密钥缺失应该在启动时炸，而不是在用户登录时才炸。
   * 生成方式：`node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`
   */
  PHONE_ENCRYPTION_KEY: base64Key32,
  /// 微信小程序 AppID / Secret（code2session 用）
  WECHAT_APP_ID: z.string().default(""),
  WECHAT_APP_SECRET: z.string().default(""),
  /**
   * 开发期固定授权码 —— 非生产环境下用它可以跳过 code2session。
   * **生产环境完全忽略这个变量**（见 design.md D10）。
   * 默认为空 = 放行关闭（连开发期也走真微信）。
   */
  WECHAT_DEV_CODE: z.string().default(""),
  /// 微信授权接口超时（毫秒）
  WECHAT_API_TIMEOUT_MS: z.coerce.number().int().positive().default(3000),
  /**
   * AI 微服务地址 —— **默认 8765**。
   *
   * ⚠️ **端口必须是 8765**：`pnpm dev:ai` 起的就是 `uvicorn ... --port 8765`，
   * 评测脚本（`eval-retrieval.mjs` / `eval-degraded.mjs`）与 `docs/eval/report.md`
   * 也都用 8765。
   *
   * ⚠️ **默认值写错的后果是「静默降级」**：连不上 AI 服务时，
   * 意图提取回退规则版、稠密通道缺席、理由回退文案 —— 接口照样 200，
   * 界面看上去「只是没那么准」，**没有任何报错**。
   * 曾经这里默认 8000，而服务实际跑 8765 → 整条 AI 链路常年降级。
   */
  AI_SERVICE_URL: z.string().url().default("http://localhost:8765"),
  AI_SERVICE_API_KEY: z.string().default(""),
  /// 冷启动阈值：匹配候选少于这个数时启用「官方活动与高信用分优先」排序
  DISCOVERY_COLD_START_THRESHOLD: z.coerce.number().int().positive().default(5),
  /// 限流：单用户单位时间内允许的匹配请求数
  DISCOVERY_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
  /// 限流窗口（毫秒）
  DISCOVERY_RATE_LIMIT_WINDOW_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(60_000),
  // ---- 对象存储（封面图直传用，S3 兼容：本地 MinIO / 生产 S3·OSS·COS）----
  /// 端点。本地是 http://localhost:9000（docker-compose 的 cb-minio）
  S3_ENDPOINT: z.string().url(),
  S3_REGION: z.string().min(1),
  /// 密钥**不给默认值** —— 缺了就启动失败，而不是运行到上传时才炸
  /// （与 PHONE_ENCRYPTION_KEY 的既有约定一致）
  S3_ACCESS_KEY: z.string().min(1),
  S3_SECRET_KEY: z.string().min(1),
  S3_BUCKET: z.string().min(1),
  /**
   * path-style 寻址。
   *
   * **不能用 `z.coerce.boolean()`** —— `Boolean("false")` 是 `true`，
   * 环境变量里的 "false" 会被当成 true。用 enum + transform 才是对的。
   */
  S3_FORCE_PATH_STYLE: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
  /// 公开访问地址前缀（含桶名）—— 封面图地址由它派生
  S3_PUBLIC_BASE_URL: z.string().url(),
  /// 预签名上传地址的有效期（秒）
  S3_UPLOAD_URL_TTL_SECONDS: z.coerce.number().int().positive().default(900),
});

/**
 * JWT 有效期字符串（如 '15m'、'7d'）。
 * jsonwebtoken 底层用 ms 库，时长必须是模板字面量类型而非普通 string，
 * 因此在此集中窄化一次，避免在各调用点散落 cast。
 */
export type DurationString = `${number}${"s" | "m" | "h" | "d"}`;

/**
 * 用 Zod 校验环境变量。
 *
 * **不能用 ConfigModule 的 `validationSchema` 选项** —— 那个选项只接受 Joi schema
 * （NestJS 内部会调 `validationSchema.validate(config)`）。传 Zod schema 进去，
 * 启动时会抛 `options.validationSchema.validate is not a function`，应用根本起不来。
 *
 * `validate` 选项接受一个自定义校验函数，正好用来接 Zod。
 * 校验失败时抛错 -> NestJS 启动失败，配置缺失不会拖到运行时才炸。
 */
export function validateEnv(
  config: Record<string, unknown>,
): Record<string, unknown> {
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  ${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("\n");
    throw new Error(`环境变量校验失败：\n${issues}`);
  }
  return parsed.data;
}

export const appConfig = registerAs("app", () => ({
  port: parseInt(process.env.API_PORT ?? "3000", 10),
  apiPrefix: process.env.API_PREFIX ?? "/api/v1",
  corsOrigins: (process.env.API_CORS_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  jwtSecret: process.env.JWT_SECRET ?? "",
  jwtExpiresIn: (process.env.JWT_EXPIRES_IN ?? "15m") as DurationString,
  /// 手机号加密主密钥（base64）—— 缺失即启动失败（envSchema 挡住了）
  phoneEncryptionKey: process.env.PHONE_ENCRYPTION_KEY ?? "",
  /// 微信小程序凭证
  wechatAppId: process.env.WECHAT_APP_ID ?? "",
  wechatAppSecret: process.env.WECHAT_APP_SECRET ?? "",
  /// 开发期固定授权码（生产环境不使用）
  wechatDevCode: process.env.WECHAT_DEV_CODE ?? "",
  /// 微信授权接口超时（毫秒）
  wechatApiTimeoutMs: Number(process.env.WECHAT_API_TIMEOUT_MS ?? 3000),
  /// AI 微服务地址 —— 默认 8765（与 `envSchema` 里的默认值同源，见那里的说明）
  aiServiceUrl: process.env.AI_SERVICE_URL ?? "http://localhost:8765",
  aiServiceApiKey: process.env.AI_SERVICE_API_KEY ?? "",
  /// 结构过滤里城市是必选维度 —— 识别不到时回落到这个代码
  defaultCityCode: process.env.DEFAULT_CITY_CODE ?? "310000",
  /// 冷启动阈值 —— 候选少于它时官方活动与高信用分优先
  discoveryColdStartThreshold: Number(
    process.env.DISCOVERY_COLD_START_THRESHOLD ?? 5,
  ),
  /// 限流上限与窗口
  discoveryRateLimitMax: Number(process.env.DISCOVERY_RATE_LIMIT_MAX ?? 10),
  discoveryRateLimitWindowMs: Number(
    process.env.DISCOVERY_RATE_LIMIT_WINDOW_MS ?? 60_000,
  ),
  // ---- 对象存储（封面图直传）----
  s3Endpoint: process.env.S3_ENDPOINT ?? "",
  s3Region: process.env.S3_REGION ?? "",
  s3AccessKey: process.env.S3_ACCESS_KEY ?? "",
  s3SecretKey: process.env.S3_SECRET_KEY ?? "",
  s3Bucket: process.env.S3_BUCKET ?? "",
  s3ForcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true",
  /// 公开访问地址前缀（含桶名）—— 封面图地址由它派生
  s3PublicBaseUrl: process.env.S3_PUBLIC_BASE_URL ?? "",
  /**
   * **签发预签名 PUT 地址时用的端点**（浏览器要能直达）。
   *
   * 为什么需要它：`s3Endpoint` 是**服务端**用的。容器化部署时它必须是 compose 的
   * service name（`http://minio:9000`），否则 api 容器连不上对象存储；但预签名 URL 是
   * **交给浏览器**去 PUT 的，浏览器在宿主机上，解析不了 `minio` ⇒ 直传必然
   * `getaddrinfo ENOTFOUND`（2026-12-13 实测：smoke 在容器化的栈上就挂在这一步）。
   *
   * ⚠️ **不能靠"把 URL 里的 host 换掉"绕过去** —— S3 的 SigV4 预签名把 `Host`
   * 算进了 canonical request，改写 host 等于签名失效（403 SignatureDoesNotMatch）。
   * 正确做法是**用指向公开端点的 client 去签**，本项就是那个端点。
   *
   * **留空 = 沿用 `s3Endpoint`**（宿主机开发时两者本来就都是 `localhost:9000`，
   * 行为与引入本项之前完全一致）。
   *
   * ⚠️ 与 `s3PublicBaseUrl` **不是同一件事**、也不能合并：后者是 GET 前缀，
   * 生产上通常指向 **CDN**；而预签名 PUT 必须打到**对象存储本体**（CDN 一般不接受 PUT）。
   */
  s3PresignEndpoint: process.env.S3_PRESIGN_ENDPOINT ?? "",
  s3UploadUrlTtlSeconds: Number(process.env.S3_UPLOAD_URL_TTL_SECONDS ?? 900),
  nodeEnv: process.env.NODE_ENV ?? "development",
  validationSchema: envSchema,
}));
