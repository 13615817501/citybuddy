# helper-matching 规格

> 把用户的求助需求与合适的帮手匹配起来，并给出可解释的候选排序。

## Requirements

### Requirement: 系统 SHALL 依据需求类别与帮手的技能标签筛选候选帮手

#### Scenario: 技能标签匹配

- **GIVEN** 帮手 A 的技能标签包含 `moving`，帮手 B 不包含
- **WHEN** 系统为类别为 `moving` 的需求生成候选
- **THEN** 帮手 B 不出现在候选结果中，帮手 A 可以出现

#### Scenario: 无匹配技能

- **GIVEN** 没有任何帮手拥有 `cleaning` 技能标签
- **WHEN** 系统为类别为 `cleaning` 的需求生成候选
- **THEN** 系统返回空候选列表并提示"暂无匹配帮手"，而不是返回不相关的帮手

### Requirement: 系统 SHALL 依据地理距离过滤超出服务半径的帮手

#### Scenario: 帮手超出半径

- **GIVEN** 帮手的可服务半径为 5 公里，需求地点距离该帮手 8 公里
- **WHEN** 系统生成候选
- **THEN** 该帮手被排除在候选之外

#### Scenario: 边界距离

- **GIVEN** 帮手的可服务半径为 5 公里，需求地点距离该帮手恰好 5 公里
- **WHEN** 系统生成候选
- **THEN** 该帮手保留在候选中（半径为闭区间）

### Requirement: 系统 SHALL 为每个候选给出可解释的匹配原因

#### Scenario: 返回匹配解释

- **GIVEN** 系统已为需求生成候选列表
- **WHEN** 系统返回候选列表
- **THEN** 每个候选包含匹配分数以及至少一条人类可读的匹配理由

#### Scenario: AI 服务不可用

- **GIVEN** AI 微服务不可用
- **WHEN** 系统生成候选
- **THEN** 系统降级为按技能与距离的规则排序，仍然返回候选及规则依据的理由

### Requirement: 系统 SHALL 排除当前不可接单的帮手

#### Scenario: 帮手已下线

- **GIVEN** 帮手状态为 `offline`
- **WHEN** 系统生成候选
- **THEN** 该帮手不出现在候选中

#### Scenario: 帮手忙碌

- **GIVEN** 帮手状态为 `busy` 且同时接单数已达上限
- **WHEN** 系统生成候选
- **THEN** 该帮手不出现在候选中
