# order-lifecycle 规格

> 从需求确认到完成/取消的订单状态机。

## Requirements

### Requirement: 系统 SHALL 只允许订单沿预定义状态迁移

#### Scenario: 合法迁移

- **GIVEN** 订单状态为 `accepted`
- **WHEN** 帮手将订单标记为开始服务
- **THEN** 订单状态变为 `in_progress`

#### Scenario: 非法迁移

- **GIVEN** 订单状态为 `pending`
- **WHEN** 客户端请求将订单直接标记为 `completed`
- **THEN** 系统拒绝该请求，返回 `ORDER_INVALID_TRANSITION` 错误码，且订单状态不变

### Requirement: 系统 SHALL 保证同一需求同时至多有一个进行中的订单

#### Scenario: 并发派单

- **GIVEN** 同一需求已有状态为 `accepted` 的订单
- **WHEN** 两个派单请求并发提交
- **THEN** 有且仅有一个成功，另一个返回 `ORDER_ALREADY_ASSIGNED`，数据库中不产生第二个进行中的订单

### Requirement: 系统 SHALL 在派单时原子地校验帮手可接单状态并占用名额

#### Scenario: 帮手在派单瞬间下线

- **GIVEN** 帮手在候选生成时可接单，但在提交派单前状态变为 `offline`
- **WHEN** 用户提交派单
- **THEN** 系统拒绝派单并返回 `HELPER_UNAVAILABLE`，帮手接单名额不被占用

#### Scenario: 名额已满

- **GIVEN** 帮手同时接单数已达上限
- **WHEN** 用户提交派单
- **THEN** 系统拒绝派单并返回 `HELPER_CAPACITY_REACHED`

### Requirement: 系统 SHALL 记录订单状态变迁历史

#### Scenario: 查询历史

- **GIVEN** 订单已发生至少一次状态变迁
- **WHEN** 用户查询订单详情
- **THEN** 响应包含按时间升序排列的状态变迁记录，含变更前状态、变更后状态与发生时间
