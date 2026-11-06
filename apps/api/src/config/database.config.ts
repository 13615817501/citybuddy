import { registerAs } from "@nestjs/config";

export const databaseConfig = registerAs("database", () => ({
  /** 运行时连接串（托管 PG 用连接池地址） */
  url: process.env.DATABASE_URL ?? "",
  /** 迁移用直连地址（Prisma schema 的 directUrl） */
  directUrl: process.env.DIRECT_URL ?? "",
  redisUrl: process.env.REDIS_URL ?? "",
}));
