# 已落地的能力规格

每个子目录是一个**能力（capability）**——业务语义单位，不是代码目录。

```
specs/
├─ account-and-identity/ # 微信授权登录、B端账号、敏感字段可见性与加密存储
├─ activity-discovery/   # AI 找局：意图识别、三路召回、匹配理由、降级、冷启动兜底
├─ activity-feedback/   # 评价采集、评分展示、信用分自动计算与人工纠偏
├─ activity-publishing/  # 发局：表单校验、AI 帮写文案、合规检测、状态流转
├─ enrollment/           # 报名：免责协议、紧急联系人复用、名额原子性、团长联系方式
└─ trust-safety/         # 信用分、敏感词库、举报、下架与封禁
```

## 每份 spec 的结构

```markdown
# <能力名>

## Purpose

<一段话：这个能力解决什么问题，边界在哪。>

## Requirements

### Requirement: <短标题>

系统应当 <可观察行为>。

#### Scenario: <场景名>

- **GIVEN** <前置条件>
- **WHEN** <触发动作>
- **THEN** <可观察结果>
```

> 注意：`Requirement` 的**标题只写短名**，`SHALL` 句式放在**正文首行** —— 这是 OpenSpec CLI 的校验要求。

## 维护规则

- **specs/ 是当前真相**。变更通过 `openspec/changes/` 的增量提议，合并后回写到这里。
- 每条 Requirement 只描述**一个**行为（要多个就拆成多条）。
- Scenario 用 Given/When/Then，覆盖正常路径 + 错误路径 + 边界。
- 不写实现细节——那是 `design.md` 和代码的事。
- 能力划分基于业务语义：如果两个需求能被同一个业务方验收，就该在同一能力下。

## 读法

代理在处理某类任务时，只需读**相关能力**的 spec，不必读全部。例如改撮合逻辑只读 `activity-discovery/spec.md`。
