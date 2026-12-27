#!/usr/bin/env node
/**
 * 评测结果文件的**机械守卫** —— 别把「一次性测试标识」存进版本库。
 *
 * ## 为什么需要它
 *
 * 评测跑的是**本地演示库**，里面混着 e2e / 冒烟 / 官方冷启验证造出来的活动，
 * 它们的标题形如「官方冷启验证1796813210237 羽毛球新手局」——
 * 带一个 **13 位时间戳**（每轮都不一样 ⇒ 纯噪声、纯脏数据）。
 *
 * ⚠️ **「文件里有一串数字」这件事本身不会报错**：
 * 评测脚本照常跑、指标照常算、CI 照常绿 ⇒ **只有人眼扫文件**才看得见。
 * 而这类脏数据一旦进了**公开仓库**，就是「一次性测试数据的原样留存」。
 *
 * 仓库约定：**规则要落成机械守卫，不只写进文档**。
 *
 * ## 检查项
 *
 * `evals/results/*.json` 里**所有活动标题**（键名含 `title` 的字符串、
 * 以及 `top` 数组里的元素）**不得含 ≥10 位连续数字** ——
 * 10 位以上只可能是**时间戳**（13 位）或**手机号**（11 位），都不是标题该有的东西。
 *
 * ⚠️ **只查标题、不查所有字符串** —— 结果文件里的
 * `00000000-0000-4000-8000-000000000001`（**合成夹具 id**）里也有 10 位数字串，
 * 全局扫会把它们全判成违规 ⇒ 误报满天飞 ⇒ 守卫就没人看了。
 *
 * 用法：`node scripts/check-eval-artifacts.mjs`（已接入根 `pnpm lint`）
 */
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const RESULTS_DIR = join(REPO_ROOT, "evals", "results");

/** ≥10 位连续数字 —— 时间戳（13 位）或手机号（11 位）。 */
const LONG_DIGITS = /\d{10,}/;

/**
 * 收集结果文件里**所有活动标题**。
 *
 * ⚠️ **判据要窄**：只看「键名含 title」与「`top` 数组的元素」——
 * 这两处就是活动标题的落点（`eval-baseline.mjs` 写 `cases[].top`）。
 * 别的位置（`rankedIds` / `activityId` …）是**标识**，不是标题，不该被判。
 */
function collectTitles(node, path, out) {
  if (Array.isArray(node)) {
    node.forEach((item, i) => {
      // `top` 数组的元素就是标题
      if (path.endsWith(".top")) {
        if (typeof item === "string")
          out.push({ path: `${path}[${i}]`, value: item });
        return;
      }
      collectTitles(item, `${path}[${i}]`, out);
    });
    return;
  }
  if (node && typeof node === "object") {
    for (const [key, value] of Object.entries(node)) {
      if (typeof value === "string" && /title/i.test(key)) {
        out.push({ path: `${path}.${key}`, value });
        continue;
      }
      collectTitles(value, `${path}.${key}`, out);
    }
  }
}

const violations = [];
const files = readdirSync(RESULTS_DIR).filter((f) => f.endsWith(".json"));
for (const file of files) {
  const json = JSON.parse(readFileSync(join(RESULTS_DIR, file), "utf8"));
  const titles = [];
  collectTitles(json, "", titles);
  for (const { path, value } of titles) {
    if (LONG_DIGITS.test(value)) {
      violations.push({ file, path, value });
    }
  }
}

if (violations.length > 0) {
  console.error(
    "\n❌ 评测结果文件里含有「一次性测试标识」（≥10 位连续数字）—— 别把脏数据存进版本库",
  );
  for (const v of violations) {
    console.error(`   ${v.file}${v.path}\n     ${v.value}`);
  }
  console.error(
    "\n   修法：生成脚本写盘前把标题脱敏（见 apps/api/scripts/eval-baseline.mjs 的 maskTitle）\n",
  );
  process.exit(1);
}

console.log(
  `✓ 评测结果文件核对通过（${files.length} 个文件：活动标题均无 ≥10 位数字串）`,
);
