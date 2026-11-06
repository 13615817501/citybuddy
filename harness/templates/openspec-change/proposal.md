# Change: <change-id 简述>

> 模板文件。复制到 `openspec/changes/<change-id>/` 后填写。
> 写给未来的自己和评审者看：他们只有这份文档和代码。

## Why

<为什么现在要做这件事。业务动机，不是"因为某某说要"。1–3 句。>

## What Changes

- <动词开头的改动点>
- <改动点>

**Out of Scope（本次不做）**

- <明确排除的内容，避免范围蔓延>

## Impact

- **受影响能力**：`<capability-name>`
- **受影响代码**：`<目录/模块>`
- **受影响端**：C端 / B端 / API / AI服务 / 数据 / 基础设施
- **破坏性变更**：无 / 有（说明兼容策略与迁移方式）

## Changes to spec

- `<capability>`：ADDED / MODIFIED / REMOVED `<requirement 名>`

## Risks

| 风险   | 影响   | 缓解     |
| ------ | ------ | -------- |
| <风险> | <影响> | <怎么防> |

## Rollback

<怎么回滚：代码 revert？数据需要回填脚本吗？迁移可逆吗？>
