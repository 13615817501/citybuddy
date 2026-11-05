# 测试夹具

跨应用测试用的固定数据。

## 约定

- 夹具数据**确定**（固定 ID、固定时间戳），保证测试可复现。
- 不使用真实用户数据；不包含任何 PII。
- AI 相关夹具单独放 `ai/`，并标注适用的 prompt 版本。

## 结构

```
fixtures/
├─ users.json       测试账号
├─ helpers.json     帮手档案
├─ requests.json    服务需求
└─ ai/              AI 评测数据集（含期望的输出结构）
```

## 使用

```ts
import helpers from '../fixtures/helpers.json';

const h = helpers.find((x) => x.skills.includes('moving'));
```

数据由 `apps/api/prisma/seed.ts` 写入开发库，与本目录保持一致。
