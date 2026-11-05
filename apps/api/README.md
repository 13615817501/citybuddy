# @citybuddy/api — 业务后端

NestJS + Prisma + PostgreSQL。**权威数据源、事务、鉴权、订单状态机**都在这里。

## 分层

```
Controller（校验 / 转发）  →  Service（领域逻辑）  →  Repository（Prisma 访问）
```

- Controller 不写业务分支。
- Service 不读 `process.env`，不直接用 PrismaClient。
- 跨服务调用不放进数据库事务。

## 目录

```
src/
├─ main.ts            引导：校验 env → 挂管道/过滤器 → Swagger → 监听
├─ app.module.ts      根模块；全局 JwtAuthGuard + RolesGuard
├─ common/            过滤器、拦截器、守卫、装饰器
├─ config/            配置 schema（zod）
├─ prisma/            PrismaService / PrismaModule
└─ modules/
   ├─ auth/           登录与令牌
   ├─ helper/         帮手搜索（示例模块）
   └─ health/         健康检查
```

## 常用命令

```bash
pnpm --filter @citybuddy/api dev            # 启动（watch）
pnpm --filter @citybuddy/api prisma:migrate # 生成并应用迁移
pnpm --filter @citybuddy/api prisma:studio # 可视化数据
pnpm --filter @citybuddy/api test           # 单测
pnpm --filter @citybuddy/api codegen        # 生成 openapi.json
```

## 约定

- 迁移只走 Prisma，不手写 `ALTER TABLE`，不改已合并的迁移。
- 出参显式映射成 DTO，不直接返回 Prisma model。
- 默认所有接口需要鉴权，公开接口显式 `@Public()`。
- 资源归属（是否本人）必须在 Service 查库判断，不能只看 JWT 角色。
