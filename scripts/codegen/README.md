# scripts/codegen/

契约 → 客户端生成。

## 流程

```
apps/api (NestJS + Swagger 注解)
   ↓ pnpm --filter @citybuddy/api codegen
openapi.json（仓库根）
   ↓ node packages/api-client/codegen.mjs
packages/api-client/src/generated/**
```

根 `package.json` 的 `pnpm codegen` 会把两步串起来。

## 规则

- `packages/api-client/src/generated/**` 是**生成物**，禁止手工编辑。
  `.claude/hooks/guard-boundaries.mjs` 会拦截对该路径的写入。
- 生成物**提交进版本库**，保证任何环境都能复现同一份客户端。
- 改了 `packages/shared` 的契约 → 必须重新跑 `pnpm codegen`，并检查 git diff。

## 校验生成是否漂移

```bash
pnpm codegen
git diff --exit-code packages/api-client/src/generated
```

CI 中把上面第二行作为检查项：diff 非空说明有人改了契约但没重新生成。
