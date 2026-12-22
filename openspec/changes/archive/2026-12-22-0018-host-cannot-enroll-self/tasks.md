# Tasks

> **本 change 只做规格**：实现已在 `fix/host-cannot-enroll-self` 分支上完成。
> 这里只负责把规则**写进规格**并在归档时并入主 specs。

- [x] 1.1 `enrollment` delta spec：**新增** Requirement「发起人不能报名自己的活动」，
      含四条 Scenario（被明确拒绝 / 详情页无报名入口 / 普通用户正常报名 / 已报名非发起人照旧）。
      **验证**：`node scripts/spec-validate.mjs` 与 `openspec validate --all --strict` 通过。

- [x] 1.2 `proposal.md` / `design.md` 写清「为什么这条规则要有规格」与
      「为什么只新增、不改既有 Requirement」（design D1）。

- [ ] 1.3 **归档**：`/opsx:archive 0018-host-cannot-enroll-self`
      ⇒ delta 并入 `openspec/specs/enrollment/spec.md`，
      change 目录进 `openspec/changes/archive/`。
      **验证**：`openspec validate --all --strict` 仍 **15 passed / 0 failed**
      （**主 specs 仍是 15 份** —— 是既有能力域里多一条 Requirement）。

## Workflow follow-up

- 归档必须等用户明确发话（与仓库的会话交接约定一致）。
