import type { MinActivityCapacity } from "@citybuddy/shared";

/**
 * 招募人数下限的**运行时**取值 —— 平台成局门槛。
 *
 * 平台口径：报名满 3 人才记为「成局」（B 端看板「成局率 (≥3人)」用的就是
 * `enrolledCount >= 3`）。`capacity < 3` 的局**在数学上永远成不了局**，
 * 所以创建活动的入参（C 端发局 + B 端官方发布，后者 `extends` 前者）一律按下限拦。
 *
 * **为什么不在运行时 import `@citybuddy/shared` 的值**：
 * shared **只产出类型声明、不产出运行时 JS**（0009a 起是 `emitDeclarationOnly`；
 * `main`/`exports` 仍指 `./src/index.ts` 给 admin/app 的打包器用），而 `apps/api` 是 CommonJS
 * 且 Nest 依赖 `emitDecoratorMetadata` —— 运行时 `require()` shared 的值**没有实现可 require**
 * （与 `cover-content-types.ts`、`common/geo/districts.ts` 同一段论证；
 * 0009a 之前的实测症状是 `nest build` 产物跑 codegen 时 `ERR_MODULE_NOT_FOUND`）。
 *
 * **解法**：`import type` 编译期擦除、运行时零依赖，取值正确性交给编译期断言 ——
 * `typeof MinActivityCapacity` 是字面量类型 `3`，shared 改了门槛而这里没跟上，
 * 下面这行赋值**直接编译不过**。
 */
export const MIN_ACTIVITY_CAPACITY: typeof MinActivityCapacity = 3;

/** 招募人数上限（与 shared 的 `CreateActivitySchema` 同值）。 */
export const MAX_ACTIVITY_CAPACITY = 500;
