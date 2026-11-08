import { registerAs } from "@nestjs/config";
import { z } from "zod";

/**
 * 环境变量校验 schema —— 配置缺失时启动即失败，而不是运行中报错。
 */
export const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  API_PORT: z.coerce.number().int().positive().default(3000),
  API_PREFIX: z.string().default("/api/v1"),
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
  AI_SERVICE_URL: z.string().url().default("http://localhost:8000"),
  AI_SERVICE_API_KEY: z.string().default(""),
});

/**
 * JWT 有效期字符串（如 '15m'、'7d'）。
 * jsonwebtoken 底层用 ms 库，时长必须是模板字面量类型而非普通 string，
 * 因此在此集中窄化一次，避免在各调用点散落 cast。
 */
export type DurationString = `${number}${"s" | "m" | "h" | "d"}`;

export const appConfig = registerAs("app", () => ({
  port: parseInt(process.env.API_PORT ?? "3000", 10),
  apiPrefix: process.env.API_PREFIX ?? "/api/v1",
  corsOrigins: (process.env.API_CORS_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  jwtSecret: process.env.JWT_SECRET ?? "",
  jwtExpiresIn: (process.env.JWT_EXPIRES_IN ?? "15m") as DurationString,
  aiServiceUrl: process.env.AI_SERVICE_URL ?? "http://localhost:8000",
  aiServiceApiKey: process.env.AI_SERVICE_API_KEY ?? "",
  nodeEnv: process.env.NODE_ENV ?? "development",
  validationSchema: envSchema,
}));
