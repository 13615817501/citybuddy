# CityBuddy 开发路线图（4 周）

> **这份表是开发的总纲。** 每个 change（模块实现）对应表里的一行，实现顺序**自上而下**。
> 当前进度用 `pnpm plan` 查看（会读取 OpenSpec 的实时状态，不修改本文件）。
>
> 排期原则：**每周检查点没达成就走降级预案，不硬扛**（降级预案见
> [`openspec/changes/0002-mvp-scope-convergence/tasks.md`](../openspec/changes/0002-mvp-scope-convergence/tasks.md)）。

## 模块总表

> **工作方式：一次只做一个模块。** 做完一个 → 归档 → 问「接下来做什么」→ 再决定下一个。
> 只有「进行中」的那一行会被完整拆分（proposal / specs / design / tasks），
> 其余模块**开工时再拆** —— 现在写大概率是错的。

| #   | 模块           | change                         | 能力域                             | 依赖 | 排期    | 验收信号                                                    |
| --- | -------------- | ------------------------------ | ---------------------------------- | ---- | ------- | ----------------------------------------------------------- |
| 1   | 范围收敛       | `0002-mvp-scope-convergence`   | —                                  | —    | W1 前半 | `openspec validate --all` 全绿；本表与 tasks 一致           |
| 2   | 检索管线       | `0003-retrieval-pipeline`      | `activity-discovery`               | 1    | W1 后半 | `/discovery` 返回带理由的结果；三路对比表有数字             |
| 3   | 账号与登录     | `0004-account-and-auth`        | `account-and-identity`             | 1    | W2 前半 | 登录 → 建号 → 存偏好链路走通；紧急联系人复用                |
| 4   | 发局与合规     | `0005-activity-publishing`     | `activity-publishing`              | 3    | W2 中段 | 三类非法输入被拒；AI 帮写可用；状态自动流转                 |
| 5   | 报名与信用闭环 | `0006-enrollment-and-feedback` | `enrollment` + `activity-feedback` | 4    | W2 后半 | 并发报名只有一个成功；信用分随评价变化                      |
| 6   | B 端运营台     | `0007-admin-console`           | `trust-safety`                     | 2, 5 | W3 前半 | 看板有真实数字；下架后 C 端不显示                           |
| 7   | C 端页面       | `0008-c-frontend`              | —                                  | 2, 5 | W3      | 四态齐全；断网有降级提示；报名闭环可演示                    |
| 8   | 交付与作品集   | `0009-delivery-and-portfolio`  | —                                  | 全部 | W3–W4   | 一键启动、CI 绿、线上可访问、README + ADR + 评测报告 + demo |

## 每周的硬检查点

| 周     | 检查点                       | 未达成时的降级动作                               |
| ------ | ---------------------------- | ------------------------------------------------ |
| W1 D3  | 意图提取（结构化输出）跑通   | 向量通道后置，先做「纯 SQL + LLM 生成理由」      |
| W1 D7  | `/discovery` 返回带理由结果  | 先投简历，简历暂不写「混合检索」，做出来再更新   |
| W2 D10 | 报名名额原子事务通过并发测试 | 报名功能改为 MVP+（但要保留 spec，标注未实现）   |
| W2 D13 | 一键启动 + CI 绿             | 先写手工启动步骤，CI 次日补                      |
| W3 D18 | C 端 4 页可演示              | 减少到「AI 找局 + 详情报名」两页，其余用接口演示 |
| W3 D21 | README + 评测报告完成        | 先出简版 README，报告补到 W4                     |

## 每个模块完成时要做的事

1. 勾完该 change 的 `tasks.md`
2. `openspec validate <change-id> --type change` 通过
3. `/opsx:archive <change-id>` 归档 → 增量合入 `openspec/specs/`
4. 更新本表该行的状态（见 `pnpm plan` 的输出）
5. 提交（提交信息用 `feat(<scope>)` / `fix(<scope>)`）
6. **若本次改动了部署配置**（compose / .env / Dockerfile / CI / Prisma schema / 接口），
   同步更新描述它的文档 —— 对照表见 [`harness/conventions/config-docs-sync.md`](../../harness/conventions/config-docs-sync.md)

## 每个模块的固定收尾项（写完 DTO 后必做）

> Swagger 有两条线，**别混**：

```
/api/docs      给人看   启动后端 dev server 就有        ← 不需要跑任何命令
openapi.json    给机器   要跑 pnpm codegen 才产出      ← 像 tsc --declaration
packages/api-client  给前端  从 openapi.json 转出来      ← 前端不手写接口类型
```

```
□ 1. Swagger 注解补齐（人写，写 DTO 时顺手做）
     每个 DTO 字段加 @ApiProperty({ description: '中文说明' })
     没有 description 的字段，Swagger 里只有类型名 —— 面试官一看就知道没打磨
     验证：启动后端后打开 http://localhost:3000/api/docs，字段都有中文说明

□ 2. 跑一次 pnpm codegen（机器做）
     导出 openapi.json 并重新生成 packages/api-client
     验证：git diff --exit-code openapi.json packages/api-client/src/generated 输出为空

□ 3. 更新本表状态 + 提交
```

## 哪些偏后端、哪些偏前端 + 对应设计稿

| 模块                | 偏重的部分                                       | 设计稿                                                                                                                                                                                                       |
| ------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 检索管线 0003       | **后端 + AI**：Python 服务、SQL、embedding、评测 | [AI 意图检索调试台](../design/screens/b-end/06-ai-intent-debug.html)                                                                                                                                         |
| 账号与登录 0004     | **后端**：鉴权、加密、事务                       | [微信授权登录与偏好设置](../design/screens/c-end/01-wechat-auth-preferences.html)                                                                                                                            |
| 发局与合规 0005     | **后端为主**：校验、内容审核                     | [发起活动](../design/screens/c-end/04-create-activity.html) · [官方种子活动发布](../design/screens/b-end/04-official-seed-publish.html)                                                                      |
| 报名与信用闭环 0006 | **后端为主**：并发事务                           | [活动详情与报名](../design/screens/c-end/05-activity-detail.html) · [个人中心与信用评价](../design/screens/c-end/06-profile-credit.html)                                                                     |
| B 端运营台 0007     | **偏前端**：Next.js 页面 + 少量后端接口          | [运营数据看板](../design/screens/b-end/02-ops-dashboard.html) · [活动审核与风控](../design/screens/b-end/03-activity-review.html) · [用户管理与信用纠偏](../design/screens/b-end/05-user-credit-adjust.html) |
| C 端页面 0008       | **纯前端**：uni-app 页面（你做）                 | [首页广场](../design/screens/c-end/02-plaza.html) · [AI 智能寻局](../design/screens/c-end/03-ai-discovery.html)                                                                                              |
| 交付与作品集 0009   | **两边**：CI、部署、文档、demo                   | [设计系统](../design/design-system.md)                                                                                                                                                                       |

> 设计稿索引见 [`docs/design/`](../design/)，token 与规范见 [design-system.md](../design/design-system.md)。

## 跨模块的待办（别漏）

| 事项                                                 | 归属   | 说明                                                                                                                                                                                                                               |
| ---------------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **暗号 → 团长联系方式** 的跨层改造                   | `0006` | 主规格已是「团长联系方式」，但 `packages/shared` 的 `SecretCodeSchema`、`apps/api` 的 `SECRET_CODE_POOL`、`docs/api`、`docs/architecture` 仍是旧的暗号实现。**这是规格先行留下的落差，实现时必须一起改，否则 spec 与代码不一致。** |
| **冷启动排序规则**（阈值判定、官方优先、信用分降序） | `0003` | 规格由 `0001-cold-start-fallback` 定义（归档后并入主规格），实现归检索链路                                                                                                                                                         |
| **`isOfficial` 字段写入 + B 端发布官方活动权限**     | `0005` | 同上，字段属发局能力                                                                                                                                                                                                               |

## 投递节奏

| 时点            | 动作             | 简历里的项目状态 |
| --------------- | ---------------- | ---------------- |
| W1 D7（11/15）  | 预热投一批       | 进行中           |
| W3 D22（12/01） | 正式投 AI 应用岗 | 已完整           |
| W4 全周         | 按面试反馈迭代   | 持续更新         |
