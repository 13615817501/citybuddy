import type { UserRole } from "@citybuddy/shared";

/**
 * 角色集合（**运行时副本**）。
 *
 * **为什么要在后端也有一份**：
 * `@citybuddy/shared` **只产出类型声明、不产出运行时 JS**（0009a 起是 `emitDeclarationOnly`），
 * 而 `apps/api` 是 CommonJS 且 Nest 依赖 `emitDecoratorMetadata` ——
 * 运行期 `require()` shared 的值**没有实现可 require**
 * （见 `common/geo/districts.ts` 与 `common/constants/preference-sub-tags.ts`
 * 里的同一段论证）。
 * 所以后端要有自己的运行时副本 —— 但**不许漂**，靠下面的**编译期**断言守住。
 */

/** 全部角色（与 shared 的 `UserRole` 逐项一致）。 */
export const USER_ROLES = [
  "member",
  "host",
  "operator",
  "admin",
] as const satisfies readonly UserRole[];

/**
 * 运营角色 —— **能进 B 端后台**。
 *
 * ⚠️ 与 `MEMBER_ROLES` 是**两套判定**：一个账号可以同时是
 * `["member","operator"]`（两边都能用），也可以只有 `["operator"]`（只能进 B 端）。
 */
export const OPERATOR_ROLES = ["operator", "admin"] as const;

/**
 * C 端角色 —— **能用 C 端用户接口**。
 *
 * ⚠️ 加上它是为了兑现 `account-and-identity` 的「运营账号不可用于 C 端」：
 * 只有 `["operator"]` 的账号调 C 端接口要拿 403。
 */
export const MEMBER_ROLES = ["member", "host"] as const;

/**
 * 编译期断言：本地副本与 shared 的角色集合**完全一致**（不多不少）。
 *
 * `Equals` 是「类型完全相同」的判定（不是子类型判定）——
 * shared 里加了一个角色、本地没跟上（或反过来），都编译不过。
 */
type Equals<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;

export const USER_ROLES_MATCH_SHARED: Equals<
  (typeof USER_ROLES)[number],
  UserRole
> = true;
