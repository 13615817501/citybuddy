/**
 * 找局页的**初始检索词** —— 用账号上已保存的偏好拼出一句自然语言。
 *
 * ⚠️ **只从 `preferenceSubTags`（细分标签）读，绝不按 `preferenceTags`（类目）反推**。
 *
 * 为什么（这是 `0008a-1` 踩过的坑）：
 * 一个类目对应多个细分标签（`sports` → 羽毛球搭子 / 网球双打 / 夜跑小队 / 极限飞盘）。
 * 用类目反推 → 用户点了 **1** 个，回显成 **4** 个都选中。
 * 「类目」是**可推导**的，「选择本身」不可推导 → 方向不能反。
 *
 * ⚠️ **也不从本地读**：`0008a-1` 的 D4 原方案说读本地键 `cb_non_category_prefs`，
 * 但那个键**已被删除**（其 D11 改成服务端 `preferenceSubTags`）。
 * → 偏好**只有服务端这一处**。
 */
import type { UserProfileDto } from "@citybuddy/api-client";

/**
 * 用账号上已保存的偏好与常住区域拼出初始检索词。
 *
 * @param profile 账号概要（`GET /users/me` 的返回）；没有登录态时传 `null`
 * @returns 一句中文描述；**账号上什么都没有时返回空串**（不编）
 */
export function buildInitialQuery(
  profile: UserProfileDto | null | undefined,
): string {
  const subTags = (profile?.preferenceSubTags ?? []).filter(
    (tag): tag is string => typeof tag === "string" && tag.length > 0,
  );
  const district = profile?.district?.trim() ?? "";

  const parts: string[] = [];
  if (subTags.length > 0) {
    parts.push(`想找${subTags.join("、")}的活动`);
  }
  if (district) {
    parts.push(`在${district}`);
  }
  return parts.join("，");
}
