# order-lifecycle 增量规格

<!-- change-id: 0001-order-cancel-reason -->
<!-- 影响能力：order-lifecycle -->

## ADDED Requirements

### Requirement: 系统 SHALL 在取消订单时记录取消原因

#### Scenario: 取消时提供了原因

- **GIVEN** 订单状态为 `accepted`
- **WHEN** 用户提交取消请求并附带取消原因
- **THEN** 订单状态变为 `cancelled`，且订单详情中可查到该取消原因

#### Scenario: 取消时未提供原因

- **GIVEN** 订单状态为 `accepted`
- **WHEN** 用户提交取消请求但未提供取消原因
- **THEN** 系统拒绝该请求并返回 `VALIDATION_ERROR`，订单状态保持不变

#### Scenario: 取消原因超出长度限制

- **GIVEN** 订单状态为 `accepted`
- **WHEN** 用户提交的取消原因长度超过 200 个字符
- **THEN** 系统拒绝该请求并返回 `VALIDATION_ERROR`，订单状态保持不变

#### Scenario: 取消原因随状态变迁记录一同留存

- **GIVEN** 订单已成功取消
- **WHEN** 用户查询订单的状态变迁历史
- **THEN** 取消这一条记录中包含该次取消的原因

## MODIFIED Requirements

### Requirement: 系统 SHALL 只允许订单沿预定义状态迁移

#### Scenario: 合法迁移

- **GIVEN** 订单状态为 `accepted`
- **WHEN** 帮手将订单标记为开始服务
- **THEN** 订单状态变为 `in_progress`

#### Scenario: 非法迁移

- **GIVEN** 订单状态为 `pending`
- **WHEN** 客户端请求将订单直接标记为 `completed`
- **THEN** 系统拒绝该请求，返回 `ORDER_INVALID_TRANSITION` 错误码，且订单状态不变

#### Scenario: 取消迁移需要原因

- **GIVEN** 订单状态为 `accepted`
- **WHEN** 客户端请求将订单取消并提供取消原因
- **THEN** 订单状态变为 `cancelled`，且取消原因被记录
