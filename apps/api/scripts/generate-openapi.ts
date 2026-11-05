/**
 * 生成 OpenAPI JSON，交给 packages/api-client 的 codegen 使用。
 *
 * 用法：pnpm --filter @citybuddy/api codegen
 * 说明：这里用 tsx 单独拉起 Nest 应用来 dump 文档，避免引入额外构建步骤。
 */
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { AppModule } from '../src/app.module';

async function main(): Promise<void> {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  await app.init();

  const config = new DocumentBuilder()
    .setTitle('CityBuddy API')
    .setVersion('1.0')
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, config);
  const target = resolve(__dirname, '../../../../openapi.json');

  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, JSON.stringify(document, null, 2), 'utf8');

  await app.close();
  console.log(`OpenAPI 已写入 ${target}`);
}

main().catch((error) => {
  console.error('OpenAPI 生成失败', error);
  process.exit(1);
});
