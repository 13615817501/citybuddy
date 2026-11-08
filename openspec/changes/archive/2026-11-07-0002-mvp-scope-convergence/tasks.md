# Tasks：MVP 范围收敛（0002-mvp-scope-convergence）

> **本 change 是规划层**，不含实现代码 —— 实现分散在后续每个模块 change 里。
> **模块总表与实时进度见 [`docs/plan/roadmap.md`](../../../docs/plan/roadmap.md)（`pnpm plan` 查看）。**
>
> **工作方式：一次只做一个模块。** 做完一个 → 归档 → 问用户接下来做什么 → 再决定下一个。
> 本 change 只维护「范围决策」与「每周检查点 / 降级预案」。

## 1. 范围决策（已完成）

- [x] 1.1 PRD 更新至 V3.1：补「评价与信用分闭环」、交付形态与合规约束、混合检索、里程碑排期 —— 验证：`docs/product/prd.md` 四节齐备
- [x] 1.2 从规格中移除本期不做、且实现成本高于面试贡献的两项：**账号注销流程**、**封面图内容审核** —— 验证：`account-and-identity` / `activity-publishing` 的增量中无对应 Requirement
- [x] 1.3 规格层切分为四个能力域：`activity-discovery` / `activity-publishing` / `enrollment` + `activity-feedback` / `account-and-identity` / `trust-safety` —— 验证：`openspec list --specs` 显示四个能力域
- [x] 1.4 明确 MVP 的五条完成标准（能一键跑起来 / AI 链路经得起追问 / 有量化对比表 / README 讲得清取舍 / 测试与 CI 绿） —— 验证：见 `docs/plan/roadmap.md`
- [x] 1.5 交付形态定为 H5 兜底 + 小程序并行；小程序类目定为「工具 - 预约/报名」 —— 验证：`docs/product/prd.md` §5
- [x] 1.6 技术选型定稿：pgvector 混合检索 + 三路召回 + RRF；embedding 供应商可配置 —— 验证：`openspec/changes/0002-mvp-scope-convergence/design.md` D1/D6
- [x] 1.7 **同步 `openspec/config.yaml` 的 context 到 V3.1** —— 它会注入到每一份 OpenSpec 产物，
      停留在 V2.0 会持续污染后续生成的规格（暗号 / 不做即时聊天 / 缺交付形态与类目约束）
      —— 验证：context 中不再出现「入场暗号」「V2.0」，且含交付形态、类目、闭环、费用不做支付四条约束
- [x] 1.8 **明确「不做在线支付」**：费用仅作展示与分摊参考，线下自行结算
      —— 理由：支付需商户资质 + 对账退款流程，MVP 周期内做不完整即负资产；微信支付商户号需企业/个体工商户主体，
      与本期个人主体冲突；支付不是 AI 应用岗的考察项
      —— 验证：PRD V3.1 更新说明与 §3 流程第 3 步均写明，「后续迭代」表含支付条目

## 2. 工程基线（已完成 —— 搭建成本地基，不属于任何业务模块）

- [x] 2.1 本地环境可跑：compose（pgvector 镜像）+ 迁移 + 种子数据 —— 验证：`pnpm db:migrate && pnpm db:seed` 成功，7 张表 + 3 用户 + 2 活动
- [x] 2.2 统一 ESLint 配置到根目录（此前 6 个包的 lint 脚本全崩） —— 验证：`pnpm lint` 全绿
- [x] 2.3 pnpm 拦截 postinstall 的问题解决（`allowBuilds`） —— 验证：`pnpm install` 成功且 prisma 引擎已下载
- [x] 2.4 Prisma 找不到根 `.env` 的问题解决（统一从根目录跑 prisma 脚本） —— 验证：`pnpm db:generate` 成功
- [x] 2.5 uni CLI 强制探测 vuex 的问题解决 —— 验证：`pnpm --filter @citybuddy/app exec vitest run` 正常退出
- [x] 2.6 apps/api 的 jest 配置与 Prisma 路径解析 —— 验证：`pnpm --filter @citybuddy/api test` 通过
- [x] 2.7 类型错误清零（`validationSchema` 取值、jwt 时长类型、openid 可空、uni 的 method 联合类型） —— 验证：`pnpm typecheck` 6 包全绿
- [x] 2.8 踩坑记录建立 —— 验证：`docs/notes/pitfalls.md` 存在且含真实条目

## 3. 每周检查点与降级预案（执行中 —— 每个模块结束时回看）

| 周     | 检查点                       | 未达成时的降级动作                               |
| ------ | ---------------------------- | ------------------------------------------------ |
| W1 D3  | 意图提取（结构化输出）跑通   | 向量通道后置，先做「纯 SQL + LLM 生成理由」      |
| W1 D7  | `/discovery` 返回带理由结果  | 先投简历，简历暂不写「混合检索」，做出来再更新   |
| W2 D10 | 报名名额原子事务通过并发测试 | 报名功能改为 MVP+（保留 spec，标注未实现）       |
| W2 D13 | 一键启动 + CI 绿             | 先写手工启动步骤，CI 次日补                      |
| W3 D18 | C 端 4 页可演示              | 减少到「AI 找局 + 详情报名」两页，其余用接口演示 |
| W3 D21 | README + 评测报告完成        | 先出简版 README，报告补到 W4                     |

## 4. 模块路线图（索引 —— 详细拆分在各自 change 开工时进行）

| #   | 模块           | change                         | 能力域                             | 依赖 | 排期    | 状态      |
| --- | -------------- | ------------------------------ | ---------------------------------- | ---- | ------- | --------- |
| 1   | 范围收敛       | `0002-mvp-scope-convergence`   | —                                  | —    | W1 前半 | ✅ 已完成 |
| 2   | 检索管线       | `0003-retrieval-pipeline`      | `activity-discovery`               | 1    | W1 后半 | 🔵 进行中 |
| 3   | 账号与登录     | `0004-account-and-auth`        | `account-and-identity`             | 1    | W2 前半 | ⚪ 待开工 |
| 4   | 发局与合规     | `0005-activity-publishing`     | `activity-publishing`              | 3    | W2 中段 | ⚪ 待开工 |
| 5   | 报名与信用闭环 | `0006-enrollment-and-feedback` | `enrollment` + `activity-feedback` | 4    | W2 后半 | ⚪ 待开工 |
| 6   | B 端运营台     | `0007-admin-console`           | `trust-safety`                     | 2, 5 | W3 前半 | ⚪ 待开工 |
| 7   | C 端页面       | `0008-c-frontend`              | —                                  | 2, 5 | W3      | ⚪ 待开工 |
| 8   | 交付与作品集   | `0009-delivery-and-portfolio`  | —                                  | 全部 | W3–W4   | ⚪ 待开工 |

> **只有「进行中」的那一行会被拆分。** 其余模块开工时再写 proposal / specs / design / tasks —— 现在写大概率是错的（这份计划今天已改过三版）。

## 完成定义

- [x] PRD 与四个能力域规格一致
- [x] 路线图、change 目录、规格三者互相可追溯
- [x] 本地环境可一键跑通，typecheck / lint / test 全绿
- [x] 本规划 change 的职责到此为止 ——「全部模块归档完成」属于 `0009-delivery-and-portfolio`
