import type { CoverContentType, CoverUploadMaxBytes } from "@citybuddy/shared";

/**
 * 封面图的**运行时**取值（内容类型与体积上限）。
 *
 * **为什么不在运行时 import `@citybuddy/shared` 的值**：
 * shared **只产出类型声明、不产出运行时 JS**（0009a 起是 `emitDeclarationOnly`），
 * 而 `apps/api` 是 CommonJS 且 Nest 依赖 `emitDecoratorMetadata` ——
 * 运行时 `require()` shared 的值**没有实现可 require**
 * （与 `common/geo/districts.ts`、`common/constants/preference-tags.ts` 同一段论证）。
 *
 * **解法**：`import type` 是**编译期擦除**的，运行时零依赖；
 * 取值的正确性由编译期断言守住：
 *
 * 1. `satisfies readonly CoverContentType[]` —— 本地不能有 shared 之外的值；
 * 2. `COVER_CONTENT_TYPES_EXHAUSTIVE` —— shared 增了类型而这里没跟上，**直接编译不过**。
 *
 * 与偏好标签（`preference-tags.ts`）是同一套样板。
 */
export const COVER_CONTENT_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const satisfies readonly CoverContentType[];

/** shared 里有没有本地漏掉的封面图类型。 */
type MissingContentType = Exclude<
  CoverContentType,
  (typeof COVER_CONTENT_TYPES)[number]
>;

/**
 * 编译期穷尽性断言 —— `MissingContentType` 不是 `never` 时这个常量就**编译不过**。
 */
export const COVER_CONTENT_TYPES_EXHAUSTIVE: MissingContentType extends never
  ? true
  : false = true;

/**
 * shared 的体积上限的**类型**（编译期链接）。
 *
 * `import type` 导入的是值，但可以在类型位置用 `typeof` 引用它 ——
 * 于是本地常量与 shared 的类型必须一致：shared 改值 → 这里赋值就编译不过。
 */
type SharedMaxBytes = typeof CoverUploadMaxBytes;

/** 封面图体积上限（字节）—— 与 shared 的 `CoverUploadMaxBytes` 编译期绑定。 */
export const COVER_MAX_BYTES: SharedMaxBytes = 5_242_880;
