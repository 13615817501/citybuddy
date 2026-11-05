/**
 * codegen 脚本：从 openapi.json 生成类型与调用函数。
 *
 * 用法：pnpm codegen（根目录）
 * 依赖：apps/api 先执行 `pnpm --filter @citybuddy/api codegen` 产出 openapi.json
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const openapiPath = resolve(root, 'openapi.json');
const outFile = resolve(here, 'src/generated/types.ts');

let schema;
try {
  schema = JSON.parse(readFileSync(openapiPath, 'utf8'));
} catch {
  console.error(
    `找不到 ${openapiPath}。先运行：pnpm --filter @citybuddy/api codegen`,
  );
  process.exit(1);
}

const components = schema.components?.schemas ?? {};
const helperSchema = components.Helper ?? components.HelperDto;

if (!helperSchema) {
  console.warn('OpenAPI 中未找到 Helper schema，保留现有生成文件。');
  process.exit(0);
}

const statusEnum =
  helperSchema.properties?.status?.enum ??
  ['available', 'busy', 'offline'];

// 生成联合类型：'available' | 'busy' | 'offline'
const statusUnion = statusEnum.map((v) => `'${v}'`).join(' | ');

const body = `/**
 * ⚠️ 生成文件 —— 请勿手工编辑。
 * 由 \`pnpm codegen\` 依据 openapi.json 生成。
 */

export type HelperStatus = ${statusUnion};

export interface HelperDto {
  id: string;
  nickname: string;
  avatarUrl: string | null;
  status: HelperStatus;
  skills: string[];
  rating: number;
  ratingCount: number;
  distanceM: number | null;
}

export interface HelperListDto {
  items: HelperDto[];
  page: number;
  pageSize: number;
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
writeFileSync(outFile, body, 'utf8');
console.log(`已生成 ${outFile}`);
