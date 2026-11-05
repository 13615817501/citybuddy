# Tasks: 订单取消需填写原因

## 1. 契约

- [ ] 1.1 在 `packages/shared/src/contracts/order.ts` 给 `OrderSchema` 增加 `cancelReason`（可空，≤200 字）
- [ ] 1.2 新增 `CancelOrderSchema`（`reason: string` 必填，1–200 字）
- [ ] 1.3 `pnpm codegen` 更新 `packages/api-client`

## 2. 后端

- [ ] 2.1 `apps/api/src/modules/order/dto/cancel-order.dto.ts` 定义取消 DTO
- [ ] 2.2 `OrderService.cancel()` 校验并写入 `cancelReason`，写入 `OrderEvent.note`
- [ ] 2.3 状态迁移到 `cancelled` 时强制要求 `reason`（缺失返回 `VALIDATION_ERROR`）
- [ ] 2.4 Prisma 无需迁移（字段已存在），确认 `orders.cancel_reason` 长度约束为 200

## 3. 前端

- [ ] 3.1 C 端 `apps/app`：取消弹窗增加必填原因输入框（≤200 字），做两阶段提交
- [ ] 3.2 B 端 `apps/admin`：订单列表与详情展示取消原因

## 4. 测试

- [ ] 4.1 单测：缺原因 → 422；正常原因 → 成功且落库
- [ ] 4.2 单测：取消事件记录 `from`/`to` 与 `note`
- [ ] 4.3 E2E：发起取消 → 详情可见原因

## 5. 文档与收尾

- [ ] 5.1 更新 `docs/api/README.md` 的错误码与接口说明
- [ ] 5.2 `pnpm lint && pnpm typecheck && pnpm test` 全绿
- [ ] 5.3 合并后归档到 `openspec/archive/`
