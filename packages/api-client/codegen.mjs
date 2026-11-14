/**
 * codegen 脚本：从 openapi.json 生成类型。
 *
 * 用法：pnpm codegen（根目录）
 * 依赖：apps/api 先执行 `pnpm --filter @citybuddy/api codegen` 产出 openapi.json
 *
 * ## 为什么是「真生成」
 *
 * 早期版本只从 openapi.json 取 3 个枚举，**其余字段列表写死在脚本里的模板**；
 * openapi.json 里没有 Activity schema 时它打个警告、照样写出同一份模板 ——
 * 是个**假生成器**：跑起来显示成功，产物却与真实契约无关。
 * 那正是 `docs/plan/roadmap.md` 缺口台账第 ⑦ 条的根因。
 *
 * 现在改成**按 `components.schemas` 真正生成**：Swagger 里有什么，产物里就有什么，
 * 字段名与类型都以 DTO 为准。
 *
 * ## 两条硬规矩
 *
 * 1. **遇到不认识的构造必须报错退出**，不许静默跳过 ——
 *    静默跳过等于把契约的不一致藏起来（0003 踩过的坑）。
 * 2. **输出必须确定**：schema 按名字排序，同一份 openapi.json 跑两次产物完全一致，
 *    否则「重跑无漂移」这条验证就失去意义。
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const openapiPath = resolve(root, "openapi.json");
const outFile = resolve(here, "src/generated/types.ts");

let openapi;
try {
  openapi = JSON.parse(readFileSync(openapiPath, "utf8"));
} catch (error) {
  console.error(
    `找不到 ${openapiPath}（${error instanceof Error ? error.message : String(error)}）。` +
      `先运行：pnpm --filter @citybuddy/api codegen`,
  );
  process.exit(1);
}

const schemas = openapi.components?.schemas ?? {};
if (Object.keys(schemas).length === 0) {
  console.error(
    "openapi.json 里没有 components.schemas —— 响应体还没有 DTO。" +
      "（见 docs/plan/roadmap.md 缺口台账第 ⑦ 条）",
  );
  process.exit(1);
}

/** 把 OpenAPI 的 schema 节点翻成 TypeScript 类型表达式。 */
function tsType(node, path) {
  if (!node || typeof node !== "object") {
    throw new Error(`schema 节点不是对象：${path}`);
  }

  // $ref —— 引用另一个 schema（类型名就是 schema 名）
  if (typeof node.$ref === "string") {
    const name = node.$ref.split("/").pop();
    if (!name) throw new Error(`无法解析 $ref：${path}`);
    return name;
  }

  // allOf —— Nest 对「属性类型是某个 class」会输出 allOf: [{$ref}]
  if (Array.isArray(node.allOf)) {
    if (node.allOf.length === 1) {
      const inner = tsType(node.allOf[0], path);
      return node.nullable ? `${inner} | null` : inner;
    }
    throw new Error(
      `不支持的 allOf（多于一个成员）：${path} —— 生成器只处理单成员 allOf`,
    );
  }

  // enum —— 字面量联合
  if (Array.isArray(node.enum)) {
    if (node.type && node.type !== "string") {
      throw new Error(`只支持字符串枚举，type=${node.type}：${path}`);
    }
    const union = node.enum.map((value) => JSON.stringify(value)).join(" | ");
    return node.nullable ? `${union} | null` : union;
  }

  switch (node.type) {
    case "string":
      return node.nullable ? "string | null" : "string";
    case "number":
    case "integer":
      return node.nullable ? "number | null" : "number";
    case "boolean":
      return node.nullable ? "boolean | null" : "boolean";
    case "array": {
      if (!node.items) {
        throw new Error(`数组没有声明 items：${path}`);
      }
      const item = tsType(node.items, `${path}[]`);
      const list = item.includes("|") ? `(${item})[]` : `${item}[]`;
      return node.nullable ? `${list} | null` : list;
    }
    case "object": {
      if (node.properties) {
        return inlineObject(node, path);
      }
      if (node.additionalProperties === true) {
        return "Record<string, unknown>";
      }
      if (
        node.additionalProperties &&
        typeof node.additionalProperties === "object"
      ) {
        const value = tsType(node.additionalProperties, `${path}.*`);
        return `Record<string, ${value}>`;
      }
      // 自由对象（OpenAPI 里就是「一个对象，形状未知」）——
      // 对应 shared 的 `z.unknown()`，用 unknown 而不是 Record<string, unknown>：
      // 前者允许数组/字符串，错误详情的形状本来就不固定。
      return "unknown";
    }
    default:
      throw new Error(
        `不支持的 schema 构造：${path}（type=${node.type ?? "缺省"}）—— ` +
          `生成器遇到不认识的构造必须报错，不许静默跳过`,
      );
  }
}

/** 内联对象类型（单行）。 */
function inlineObject(node, path) {
  const required = new Set(node.required ?? []);
  const parts = Object.entries(node.properties).map(([key, prop]) => {
    const optional = required.has(key) ? "" : "?";
    return `${key}${optional}: ${tsType(prop, `${path}.${key}`)}`;
  });
  return `{ ${parts.join("; ")} }`;
}

/** 把描述变成 JSDoc 注释（多行 + 转义注释结束符）。 */
function jsDoc(description) {
  if (!description) return "";
  const lines = String(description)
    .replace(/\*\//g, "*\\/")
    .split("\n")
    .map((line) => (`   * ${line}`).trimEnd());
  return `  /**\n${lines.join("\n")}\n   */\n`;
}

/** 一个 schema → 一段 TS 声明。 */
function renderSchema(name, node) {
  if (node.type === "object" && node.properties) {
    const required = new Set(node.required ?? []);
    const fields = Object.entries(node.properties).map(([key, prop]) => {
      const optional = required.has(key) ? "" : "?";
      const type = tsType(prop, `${name}.${key}`);
      return `${jsDoc(prop.description)}  ${key}${optional}: ${type};`;
    });
    return `export interface ${name} {\n${fields.join("\n")}\n}`;
  }

  // 非对象 schema（例如顶层的枚举）
  return `export type ${name} = ${tsType(node, name)};`;
}

// 按名字排序 —— 输出必须是确定的，否则「重跑无漂移」验不出来
const names = Object.keys(schemas).sort();
const body = names.map((name) => renderSchema(name, schemas[name])).join("\n\n");

const output = `/**
 * ⚠️ 生成文件 —— 请勿手工编辑。
 * 由 \`pnpm codegen\` 依据 openapi.json 生成。
 *
 * 类型名 = OpenAPI 的 schema 名（即后端 DTO 的类名），
 * 字段名与类型都以 DTO 为准 —— 后端改了 DTO，这里重跑一次就同步。
 */

${body}
`;

mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, output, "utf8");
console.log(`已生成 ${outFile}（${names.length} 个类型）`);
