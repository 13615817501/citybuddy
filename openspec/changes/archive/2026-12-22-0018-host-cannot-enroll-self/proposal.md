# 0018 · 发起人不能报名自己的活动（补规格）

> 这是 `fix/host-cannot-enroll-self` 的**规格补丁**：代码已经修完（同一个分支），
> 本 change 负责把这条规则**写进规格**，并在归档时并入 `openspec/specs/enrollment/`。

## Why

2026-12-22 修掉了「团长可以报名自己发起的活动」这个漏洞（后端 409
`HOST_CANNOT_ENROLL_SELF` + 前端隐藏报名/举报入口），**但规格里没有这条规则** ——
`enrollment` 主规格全文没有「发起人不能报名自己」这一条。

⇒ **规则存在、代码执行、规格没写** = 下一个人按规格「修」回去的种子。
规格缺口必须补上。

## What Changes

- `enrollment` **新增**一条 Requirement「发起人不能报名自己的活动」
  （含四条 Scenario：被明确拒绝 / 详情页无报名入口 / 普通用户正常报名 / 已报名非发起人照旧）。
- ⚠️ **只新增、不改既有 Requirement** ⇒ 没有 REMOVED/ADDED 换名问题，
  也不动任何既有 Scenario。

## Capabilities

### New Capabilities

（无 —— 改的是既有 `enrollment` 能力域。）

### Modified Capabilities

- `enrollment`：**新增** Requirement「发起人不能报名自己的活动」。

## Out of Scope

- 不改实现（实现已在 `fix/host-cannot-enroll-self` 分支上）。
- 不动 0010a 的检索逻辑、不动 0009b / 0013 已归档目录。

## Impact

**规格**

| 文件                                | 改动                                                                                        |
| ----------------------------------- | ------------------------------------------------------------------------------------------- |
| `openspec/specs/enrollment/spec.md` | 归档时并入新 Requirement（**主 specs 仍是 15 份** —— 是**已有**能力域里多一条 Requirement） |

**破坏性变更**：无（规格补丁；行为变更在同一个 fix 分支里）。
