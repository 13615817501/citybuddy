import type { PreferenceTag } from "@citybuddy/shared";

/**
 * 偏好标签的**运行时**取值。
 *
 * **为什么不在运行时 import `@citybuddy/shared` 的值**：
 * shared **只产出类型声明、不产出运行时 JS**（0009a 起是 `emitDeclarationOnly`），
 * 而 `apps/api` 是 CommonJS 且 Nest 依赖 `emitDecoratorMetadata` ——
 * 运行时 `require()` shared 的值**没有实现可 require**
 * （见 `common/geo/districts.ts` 里同一段论证）。
 *
 * **解法**：`import type` 是**编译期擦除**的，运行时零依赖；
 * 值的正确性由两道编译期断言守住：
 *
 * 1. `satisfies readonly PreferenceTag[]` —— 本地不能有 shared 之外的值；
 * 2. `PREFERENCE_TAGS_EXHAUSTIVE` —— shared 增了标签而这里没跟上，**直接编译不过**。
 *
 * 两侧都断，所以不需要运行时读 shared，也不需要额外的测试来守一致性。
 */
export const PREFERENCE_TAGS = [
  "sports",
  "food",
  "outdoor",
  "culture",
  "boardgame",
  "study",
  "walking",
  "music",
] as const satisfies readonly PreferenceTag[];

/** shared 里有没有本地漏掉的标签。 */
type MissingTag = Exclude<PreferenceTag, (typeof PREFERENCE_TAGS)[number]>;

/**
 * 编译期穷尽性断言 —— `MissingTag` 不是 `never` 时这个常量就**编译不过**。
 *
 * 它导出而不是只用 `void` 消费，是为了在 `noUnusedLocals` 下也留得住，
 * 同时让「这条断言存在」这件事在代码里看得见。
 */
export const PREFERENCE_TAGS_EXHAUSTIVE: MissingTag extends never
  ? true
  : false = true;
