import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { resolve } from "node:path";

/**
 * 载入根目录的 `.env`。
 *
 * **为什么需要它**：Nest 应用用 `ConfigModule` 读 `.env`（见 `app.module.ts`），
 * 但独立脚本（seed / 回填 / 冒烟）跑在 Nest 之外 —— 拿不到 `.env`，
 * 于是 `DATABASE_URL` 这类变量会缺失。
 *
 * 脚本可能从仓库根目录跑（`pnpm db:seed`），也可能从 `apps/api` 跑
 * （`pnpm --filter @citybuddy/api ...`），所以两个路径都试。
 *
 * 找不到 `.env` 时不报错 —— CI / 容器里通常用真实环境变量。
 */
export function loadRootEnv(): void {
  for (const candidate of [".env", "../../.env"]) {
    const path = resolve(process.cwd(), candidate);
    if (existsSync(path)) {
      loadEnvFile(path);
      return;
    }
  }
}
