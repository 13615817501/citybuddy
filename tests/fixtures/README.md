# 测试夹具

跨应用测试用的固定数据。

## 约定

- 夹具数据**确定**（固定 ID、固定时间戳），保证测试可复现。
- 不使用真实用户数据；不包含任何 PII。
- AI 相关夹具单独放 `ai/`，并标注适用的 prompt 版本。

## 结构

```
fixtures/
├─ users.json       测试账号（成员 / 局长 / 运营）
├─ activities.json  活动（局）
├─ enrollments.json 报名记录
└─ ai/              AI 评测数据集（含期望的输出结构）
```

## 使用

```ts
import activities from "../fixtures/activities.json";

const a = activities.find((x) => x.category === "sports");
```

开发库种子数据见 `apps/api/prisma/seed.ts`，与本目录保持一致。
