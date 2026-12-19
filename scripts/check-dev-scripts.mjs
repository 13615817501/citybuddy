#!/usr/bin/env node
/**
 * 根 `dev` 脚本的**机械守卫** —— 对应
 * [`docs/plan/roadmap.md`](../docs/plan/roadmap.md)「跨模块的待办（别漏）」表里
 * 「`apps/app` 缺裸 `dev` 脚本 → `pnpm dev` 静默不起 C 端 H5」那条（0011 修）。
 *
 * ## 为什么需要它
 *
 * ⚠️ **pnpm 对「缺脚本的包」是静默跳过、退出码 0** ——
 * 根 `dev` 少起一个服务时，**没有任何报错**：命令返回 0、日志里只是少了一段，
 * 症状是「5173 从来没人监听」或「B 端页面报接口失败」，看起来像别处的 bug。
 *
 * 这就是 0009a 之前的真实状况：`apps/app` 只有 `dev:h5` / `dev:mp-weixin` / `dev:app`，
 * 而根 `dev` 用 `--filter "./apps/*"` 的通配写法 ⇒ C 端**从来没被 `pnpm dev` 起过**，
 * 而 CI 全绿、本地「也全绿」（因为大家都是手动跑 `pnpm dev:app`）。
 *
 * **规则要落成机械守卫，不只写进文档**（仓库约定）。
 *
 * ## 检查项
 *
 * 1. 根 `scripts.dev` 里 `--filter` 列出的每个包**都必须有 `dev` 脚本**
 *    —— 否则根 `dev` 会静默跳过它；
 * 2. 根 `dev` 必须覆盖**三个 Node 服务**（api / admin / app）
 *    —— 少一个就是「又一个服务静默没起」，删掉得有人明确决定；
 * 3. `apps/app` 的裸 `dev` 必须与 `dev:h5` **同一条命令**
 *    —— 裸 `dev` 默认哪个平台是 C 端的决定（0011 定为 H5），不许悄悄漂移。
 *
 * 用法：`node scripts/check-dev-scripts.mjs`（已接入根 `pnpm lint`）
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = join(fileURLToPath(import.meta.url), "..", "..");

/** 读一个 JSON 文件。 */
function readJson(relPath) {
  return JSON.parse(readFileSync(join(REPO_ROOT, relPath), "utf8"));
}

/** 包名 → 它的 package.json 相对路径（workspace 里包名就是目录名，除 scoped）。 */
const PACKAGE_PATHS = {
  "@citybuddy/api": "apps/api/package.json",
  "@citybuddy/admin": "apps/admin/package.json",
  "@citybuddy/app": "apps/app/package.json",
  "@citybuddy/shared": "packages/shared/package.json",
  "@citybuddy/ui": "packages/ui/package.json",
  "@citybuddy/api-client": "packages/api-client/package.json",
};

/** 根 `dev` 必须覆盖的三个 Node 服务（C 端 AI 服务是 Python，不在 workspace 里）。 */
const REQUIRED_SERVICES = ["@citybuddy/api", "@citybuddy/admin", "@citybuddy/app"];

const problems = [];

const rootPkg = readJson("package.json");
const devScript = rootPkg.scripts?.dev ?? "";

/** 从根 `dev` 脚本里抽出 `--filter <name>` 的包名。 */
const filters = [...devScript.matchAll(/--filter\s+"?([^\s"]+)"?/g)].map(
  (m) => m[1],
);

if (filters.length === 0) {
  problems.push(
    `根 scripts.dev 里没有 --filter：${devScript}\n` +
      `  → 守卫没法知道根 dev 到底要起哪些服务；写成显式 --filter 列表`,
  );
}

for (const name of filters) {
  const relPath = PACKAGE_PATHS[name];
  if (!relPath) {
    problems.push(
      `根 scripts.dev 里出现了未登记的包 ${name}\n` +
        `  → 在本脚本的 PACKAGE_PATHS 里补上它的 package.json 路径`,
    );
    continue;
  }
  const pkg = readJson(relPath);
  if (!pkg.scripts?.dev) {
    problems.push(
      `${relPath} 没有 dev 脚本，但根 scripts.dev 引用了它\n` +
        `  → pnpm 会**静默跳过、退出码 0**：根 dev 起不了这个服务，且没有任何报错`,
    );
  }
}

for (const name of REQUIRED_SERVICES) {
  if (!filters.includes(name)) {
    problems.push(
      `根 scripts.dev 没有起 ${name}\n` +
        `  → 三个 Node 服务（api / admin / app）少一个，就是「又一个服务静默没起」`,
    );
  }
}

// apps/app 的裸 `dev` 必须与 `dev:h5` 同命令（0011 定：裸 dev = H5）
const appPkg = readJson(PACKAGE_PATHS["@citybuddy/app"]);
if (appPkg.scripts?.dev !== appPkg.scripts?.["dev:h5"]) {
  problems.push(
    `apps/app 的 scripts.dev（${appPkg.scripts?.dev}）与 scripts["dev:h5"]` +
      `（${appPkg.scripts?.["dev:h5"]}）不一致\n` +
      `  → 裸 dev 默认的平台是 C 端的决定（0011 定为 H5）；要改就两处一起改`,
  );
}

if (problems.length > 0) {
  console.error("✗ 根 dev 脚本核对失败：\n");
  for (const problem of problems) console.error(`  · ${problem}\n`);
  process.exit(1);
}

console.log(
  `✓ 根 dev 脚本核对通过（${filters.length} 个服务：${filters.join(" / ")}；` +
    `apps/app 的裸 dev = dev:h5）`,
);
