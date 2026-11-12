/**
 * codegen 脚本：从 openapi.json 生成类型与调用函数。
 *
 * 用法：pnpm codegen（根目录）
 * 依赖：apps/api 先执行 `pnpm --filter @citybuddy/api codegen` 产出 openapi.json
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const openapiPath = resolve(root, "openapi.json");
const outFile = resolve(here, "src/generated/types.ts");

let schema;
try {
  schema = JSON.parse(readFileSync(openapiPath, "utf8"));
} catch {
  console.error(
    `找不到 ${openapiPath}。先运行：pnpm --filter @citybuddy/api codegen`,
  );
  process.exit(1);
}

const components = schema.components?.schemas ?? {};
const activitySchema = components.Activity;

// 注意：`ActivityDto` 的**字段列表是下面模板里写死的**，OpenAPI 里有没有 Activity schema
// 只影响三个枚举（category / status / feeMode）的取值能不能自动取到；
// 取不到就用下面写明的默认值。
//
// 早期版本在这里「找不到 Activity schema 就保留现有生成文件」——
// 那是个**静默的空操作**：生成文件从此再也不更新，跑起来还显示成功。
// 宁可生成出来让人看 diff，也不要假装成功。
if (!activitySchema) {
  console.warn(
    "⚠️ OpenAPI 中未找到 Activity schema，枚举将使用内置默认值。" +
      "（响应体还没有 DTO —— 见 docs/plan/roadmap.md 的缺口台账）",
  );
}

const enumUnion = (name, fallback) => {
  const prop = activitySchema?.properties?.[name];
  const values = prop?.enum;
  if (!Array.isArray(values) || values.length === 0) return fallback;
  return values.map((v) => `'${v}'`).join(" | ");
};

const categoryUnion = enumUnion(
  "category",
  "'sports' | 'food' | 'outdoor' | 'culture' | 'boardgame' | 'study' | 'other'",
);
const statusUnion = enumUnion(
  "status",
  "'draft' | 'open' | 'full' | 'ongoing' | 'completed' | 'cancelled' | 'offline'",
);
const feeModeUnion = enumUnion("feeMode", "'free' | 'aa' | 'fixed'");

const body = `/**
 * ⚠️ 生成文件 —— 请勿手工编辑。
 * 由 \`pnpm codegen\` 依据 openapi.json 生成。
 */

export type ActivityCategory = ${categoryUnion};

export type ActivityStatus = ${statusUnion};

export type FeeMode = ${feeModeUnion};

export interface ActivityDto {
  id: string;
  hostId: string;
  hostNickname: string;
  hostCreditScore: number;
  isOfficial: boolean;
  title: string;
  coverUrl: string | null;
  description: string;
  category: ActivityCategory;
  tags: string[];
  city: string;
  district: string | null;
  /** 行政区划代码（GB/T 2260）—— 结构过滤与排序用；中文名保留给展示 */
  cityCode: string | null;
  districtCode: string | null;
  address: string | null;
  latitude: number;
  longitude: number;
  scheduledAt: string;
  durationMinutes: number;
  capacity: number;
  enrolledCount: number;
  feeMode: FeeMode;
  feeCents: number | null;
  status: ActivityStatus;
  aiSummary: string | null;
  createdAt: string;
}

export interface ActivityListDto {
  items: ActivityDto[];
  page: number;
  pageSize: number;
  total?: number;
}

export interface EnrollmentDto {
  id: string;
  activityId: string;
  userId: string;
  userNickname: string;
  status: 'pending' | 'confirmed' | 'cancelled' | 'attended';
  emergencyContactName: string;
  emergencyContactPhone: string;
  agreementAcceptedAt: string;
  secretCode: { phrase: string; kind: 'outfit' | 'item' | 'action' } | null;
  createdAt: string;
}

export interface ErrorDto {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}
`;

mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, body, "utf8");
console.log(`已生成 ${outFile}`);
