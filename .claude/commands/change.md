---
description: 从头到尾执行一个 OpenSpec 变更（实现 tasks 并逐条勾选）
argument-hint: <change-id>
---

执行 change：**$ARGUMENTS**

步骤：

1. 读 `openspec/changes/$ARGUMENTS/proposal.md`、`tasks.md`、`specs/**`，确认范围。
2. 确认这次涉及哪些应用，据此加载对应角色约束：
   - `apps/api` → 后端分层、鉴权、Prisma 规范
   - `apps/ai-service` → prompt 版本化、模型调用规范
   - `apps/app` / `apps/admin` → 契约消费、端适配
   - 跨端 → 先跑 `pnpm codegen`
3. 按 `tasks.md` 顺序实现，**每完成一条立刻勾选**（`- [ ]` → `- [x]`）。
4. 遇到 spec 没覆盖的情况：**回到 spec 补 delta**，不要默默偏离。
5. 实现完成后执行 `verify-change` 技能的全部检查项。
6. 汇报：改动文件、真实验证输出、未验证项、遗留问题。

约束：
- 一次只推进一个 change。
- 发现顺带能修的小问题，单独列出询问，不混进本次改动。
- 不在未运行检查的情况下声称通过。
