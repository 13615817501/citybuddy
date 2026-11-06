---
name: db-migration
description: 数据库结构变更的规范流程。当需要修改 Prisma schema、新增/修改表或字段、涉及数据回填时使用。触发词：数据库、schema、迁移、migration、加字段、改表、建表、数据回填。
---

# 数据库迁移

## 铁律

1. **只通过 Prisma 迁移**：`pnpm --filter @citybuddy/api prisma:migrate`。
   禁止手写 `ALTER TABLE`、禁止直接改数据库、禁止删迁移目录。
2. **不改已合并的迁移文件**。要改就新建一个迁移。
3. **迁移文件必须进版本库**，且与代码改动在**同一个提交**。
4. 破坏性变更（删列、改类型、改名）必须**分多次发布**：先双写兼容，再清理。

## 流程

### 1. 改 schema

编辑 `apps/api/prisma/schema.prisma`：

```prisma
model Activity {
  id            String   @id @default(uuid()) @db.Uuid
  hostId        String   @map("host_id") @db.Uuid
  status        ActivityStatus @default(OPEN)
  capacity      Int
  enrolledCount Int      @default(0) @map("enrolled_count")
  createdAt     DateTime @default(now()) @map("created_at")

  @@index([status])
  @@index([hostId])
  @@map("activities")
}
```

约定：

- 表名复数 snake_case（用 `@@map`）。
- 字段名 camelCase（用 `@map` 转 snake_case）。
- 主键用 `uuid`。
- 外键必须建索引。
- 枚举字段给默认值。
- 时间字段 `createdAt` / `updatedAt`。
- 外键**必须**显式建索引。
- 枚举字段给默认值。

### 2. 生成并检查迁移

```bash
pnpm --filter @citybuddy/api prisma:migrate --name add_activity_is_official
```

**人工检查生成的 SQL**：字段类型、默认值、非空约束、索引、外键行为（`onDelete`）。

### 3. 大表变更

数据量大的表（用户、活动、报名、日志）：

- 加索引用 `CREATE INDEX CONCURRENTLY`（Prisma 需手写迁移 SQL）。
- 改列类型用「新列 + 双写 + 回填 + 切读 + 删旧列」四步。
- 加非空列：先可空 → 回填 → 再加约束。

### 4. 数据回填

写一次性脚本（`scripts/`）执行回填，**不要**把回填逻辑混进迁移（迁移只管结构）。

```
scripts/backfill/2026-11-activity-is-official.sql
```

### 5. 验证

```bash
pnpm db:migrate          # 应用到开发库
pnpm db:studio           # 目视检查
pnpm --filter @citybuddy/api test    # 相关测试仍通过
```

### 6. 回滚

- 结构迁移一般**不可逆**。回滚靠「回退代码 + 前向修复」。
- 删列类变更：发布前确认数据已无价值，或先做备份导出脚本。

## 与 spec 的关系

涉及数据结构变更的需求，**必须**有对应的 OpenSpec change：

- `proposal.md` 的 Impact 里写明「受影响端：数据」
- `tasks.md` 里包含「生成 Prisma 迁移」这一条
- 涉及不变量（如"同一活动至多一个名额占用上限"）的，在 spec 里补 Scenario

## 常见错误

| 错误             | 后果               | 正确做法          |
| ---------------- | ------------------ | ----------------- |
| 手写 ALTER TABLE | 与 Prisma 状态漂移 | 用 prisma migrate |
| 改已合并的迁移   | 新环境建库失败     | 新建迁移          |
| 迁移不进版本库   | 团队环境不一致     | 提交              |
| 大表直接加索引   | 锁表               | CONCURRENTLY      |
| 回填写进迁移     | 迁移超时、不可重放 | 单独脚本          |
