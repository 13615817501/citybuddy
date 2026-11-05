# 已落地的能力规格

每个子目录是一个**能力（capability）**——业务语义单位，不是代码目录。

```
specs/
├─ helper-matching/     # 需求理解与帮手撮合
├─ order-lifecycle/     # 订单状态机
├─ user-auth/           # 注册登录与鉴权
└─ review/              # 双向评价与评分
```

## 每份 spec 的结构

```markdown
# <能力名>

<一段话：这个能力解决什么问题，边界在哪。>

## Requirements

### Requirement: <能力> SHALL <可观察行为>

#### Scenario: <场景名>
- **GIVEN** <前置条件>
- **WHEN** <触发动作>
- **THEN** <可观察结果>
```

## 维护规则

- **specs/ 是当前真相**。变更通过 `openspec/changes/` 的增量提议，合并后回写到这里。
- 每条 Requirement 只描述**一个**行为（要多个就拆成多条）。
- Scenario 用 Given/When/Then，覆盖正常路径 + 错误路径 + 边界。
- 不写实现细节——那是 `design.md` 和代码的事。
- 能力划分基于业务语义：如果两个需求能被同一个业务方验收，就该在同一能力下。

## 读法

代理在处理某类任务时，只需读**相关能力**的 spec，不必读全部。例如改撮合逻辑只读 `helper-matching/spec.md`。
