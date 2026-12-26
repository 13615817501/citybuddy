# 0015 · 个人中心「我参与的」显示活动标题并可跳转到活动详情

## Why

**现象**：C 端个人中心「我参与的」里，每一行渲染成

```
活动 00000000...        ← 活动 id 的前 8 位
pending                 ← 英文状态枚举直出
```

—— 用户**看不出是哪个局**，也**点不进去**（列表项没有 click handler）。

**根因**：`GET /enrollments/mine` 返回的 `EnrollmentDto` **只有 `activityId`，没有活动标题**
（`packages/shared/src/contracts/enrollment.ts`）⇒ 前端拿不到标题，只能渲染 id 前 8 位。

**为什么现在做**：这是 0009b 作品集文档的 demo 走查里被**读者当场撞见**的问题 ——
`docs/portfolio/README.md` §2.4 已把它登记为「已知毛刺」。
作品集首页上的「已知毛刺」比功能缺口更伤：它说明**作者自己也没走完自己的 demo**。

**归属（不是 0009b 回归）**：`git log -L 299,304:apps/app/src/pages/profile/index.vue`
→ 这行渲染来自 **`b38b727 feat(0008c-2): C 端个人中心`（2026-11-23）**，
从那时起就是这样；0009b 一行没碰过 `apps/app/`。

**规格现状**：`c-end-profile` 的「我的活动区分参与的与发起的」只要求
「展示这 2 个活动的列表」，**没要求标题或跳转** ⇒ 现状**不违反规格**，
但明显是欠账 ⇒ 这次**把要求补进规格**，并改实现。

## What Changes

1. **契约（`packages/shared`）**：**新增一个专用响应类型** `MyEnrollmentSchema`
   （**Owner 2026-12-22 拍板：拆，不复用 `EnrollmentSchema`**）：
   - `activityTitle: string | null` —— 活动**当前**标题；
   - `activityStartsAt: string | null` —— 活动开始时间（ISO8601）。
     ⚠️ **报名创建/详情响应不带这两个字段** —— 复用 `EnrollmentSchema` 会让
     「报名成功」的响应里也冒出活动标题/时间（**纯属多余**，且是另一个语义）。
     ⇒ 新建 `MyEnrollmentSchema` / `MyEnrollmentDto`，**只有 `GET /enrollments/mine` 用它**。
     ⚠️ **不加封面图/地点/费用**：列表只负责「定位」，不负责「展示卡片」；
     每多一个字段就多一处要跟着改（DTO、读模型、契约、drift、前端）。
2. **后端（`apps/api`）**：`GET /enrollments/mine` 的**读模型**一次 join 活动表
   带出标题与开始时间 —— **禁止 N+1**（逐条取详情），
   并映射成新的 `MyEnrollmentDto`（**不是** `EnrollmentDto`）。
   活动已被删除时字段给 `null`（`null` 是「拿不到」，不是「空标题」）。
3. **前端（`apps/app`）**：
   - 「我参与的」列表项显示**活动标题**（不再是 id 前 8 位），时间为辅；
   - 列表项**可点击**跳到 `/pages/activity-detail/index?id=…`；
   - 状态显示**中文**（现在 `pending` 是英文枚举直出）；
   - ⚠️ **活动已不存在时**（`activityTitle` 为 `null`）显示占位
     「**该活动已下架或不存在**」—— **不编造标题、不用 id 前 8 位**；
     仍**可点击**（点了详情页给**空态**，不展示任何旧内容）。
4. **规格**：
   - `enrollment` **新增** Requirement「我的报名列表带上活动信息」（ADDED）；
   - `c-end-profile` **修改** Requirement「我的活动区分参与的与发起的」
     （MODIFIED，**完整重述**并补两条 Scenario）。
5. **测试**：e2e（个人中心显示标题 + 点击跳转）、`dto-drift` 补字段断言、
   后端读模型单测。

## Capabilities

### New Capabilities

（无 —— 本轮**不新增能力域**：改的是既有 `enrollment` 与 `c-end-profile` 的行为。）

### Modified Capabilities

- `enrollment`：**新增**一条 Requirement ——「我的报名列表带上活动信息」
  （标题 + 开始时间；活动不存在时字段为 `null`；一次查询拿全，不允许 N+1）。
- `c-end-profile`：**修改** Requirement「我的活动区分参与的与发起的」——
  「我参与的」SHALL 展示**活动标题**（而不是 id）、SHALL 可**点击跳转到活动详情**、
  状态 SHALL 显示**中文**。

## Out of Scope

- **「我发起的」不动** —— 它已经是完整的活动对象（有标题、时间、地点）。
- 不做列表**分页/搜索**（个人中心的量级不需要）。
- 不动评价闭环、导出报名表、待评价入口。
- **不修「三路召回」文案** —— 那是 0010a 拍板的历史叫法（结构过滤 + 两路打分），
  最多 P3 搭车，**不改检索逻辑**。
- 不动 0009b 已合并的任何东西；不碰线上部署、种子封面图、0016 embedding。

## Impact

**契约 / 共享包**

| 文件                                          | 改动                                                                                                           |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `packages/shared/src/contracts/enrollment.ts` | **新增** `MyEnrollmentSchema`（`EnrollmentSchema` **不动**）：`activityTitle` / `activityStartsAt`（nullable） |
| `packages/api-client`                         | `pnpm codegen` 重新生成（**不手改**）                                                                          |

**后端**

| 文件                                                       | 改动                                       |
| ---------------------------------------------------------- | ------------------------------------------ |
| `apps/api/src/modules/enrollment/enrollment.service.ts`    | 「我的报名」读模型 join 活动表             |
| `apps/api/src/modules/enrollment/enrollment.repository.ts` | 查询带出活动标题/时间（一次查询）          |
| `apps/api/src/modules/enrollment/dto/enrollment.dto.ts`    | DTO 补两个字段（**双写**，`dto-drift` 守） |

**前端**

| 文件                                   | 改动                                        |
| -------------------------------------- | ------------------------------------------- |
| `apps/app/src/pages/profile/index.vue` | 显示标题 + 时间、状态中文、列表项可点击跳转 |

**规格 / 文档**

| 文件                                   | 改动                                        |
| -------------------------------------- | ------------------------------------------- |
| `openspec/specs/enrollment/spec.md`    | 并入新 Requirement                          |
| `openspec/specs/c-end-profile/spec.md` | 并入修改后的 Requirement                    |
| `docs/portfolio/README.md`             | §2.4 的「已知毛刺」去掉（修完就不该再挂着） |
| `docs/notes/pitfalls.md`               | 踩到的坑当场记                              |

**破坏性变更**：无 —— 契约是**纯新增类型**（additive），
`EnrollmentSchema` / `EnrollmentDto` **一字不改**；
接口路径与既有字段不变，老客户端忽略新端点的返回即可。

**不影响**：数据库 schema（**无迁移** —— 标题与时间在活动表里，读模型 join 出来即可）、
检索逻辑、评价与信用分、0009b 的文档与截图。
