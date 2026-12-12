/**
 * @citybuddy/shared —— 跨端契约的唯一事实源。
 *
 * 规则：
 * 1. 跨端消费的字段只在这里定义（Zod schema + z.infer 类型）。
 * 2. 各端不得复制一份接口类型。
 * 3. JSON 层字段用 camelCase；数据库层 snake_case，转换只在后端 Repository 边界发生。
 */

export * from "./contracts/common";
export * from "./contracts/geo";
export * from "./contracts/user";
export * from "./contracts/auth";
export * from "./contracts/activity";
export * from "./contracts/enrollment";
export * from "./contracts/feedback";
export * from "./contracts/trust";
export * from "./contracts/ai-debug";
export * from "./contracts/admin";
