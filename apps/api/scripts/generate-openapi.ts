/**
 * 生成 OpenAPI JSON，交给 packages/api-client 的 codegen 使用。
 *
 * 用法：pnpm --filter @citybuddy/api codegen
 *
 * **必须用编译产物跑，不能用 tsx**：
 * tsx 底层是 esbuild，而 esbuild 不支持 `emitDecoratorMetadata` ——
 * Nest 的 DI 靠装饰器元数据解析构造函数参数，用 tsx 跑会得到
 * `Cannot read properties of undefined (reading 'get')`（ConfigService 没注进去）。
 * 所以脚本先 `nest build`，再用 node 跑编译后的产物。
 */
import { NestFactory } from "@nestjs/core";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { AppModule } from "../src/app.module";

/**
 * 从当前文件向上找到 monorepo 根（含 `pnpm-workspace.yaml` 的那一层）。
 *
 * 不能用固定的 `../../..` —— 脚本在源码目录与编译产物目录里的深度不同，
 * 写死相对路径就会出现「产物写到仓库外面去了」。
 */
function findRepoRoot(start: string): string {
  let dir = resolve(start);
  for (;;) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) {
      throw new Error(
        `找不到 monorepo 根目录（从 ${start} 向上没找到 pnpm-workspace.yaml）`,
      );
    }
    dir = parent;
  }
}

async function main(): Promise<void> {
  const app = await NestFactory.create(AppModule, { logger: ["error"] });
  await app.init();

  const config = new DocumentBuilder()
    .setTitle("CityBuddy API")
    .setVersion("1.0")
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, config);
  const target = join(findRepoRoot(__dirname), "openapi.json");

  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, JSON.stringify(document, null, 2), "utf8");

  await app.close();
  console.log(`OpenAPI 已写入 ${target}`);
}

main().catch((error) => {
  console.error("OpenAPI 生成失败", error);
  process.exit(1);
});
