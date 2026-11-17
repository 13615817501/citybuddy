import type { User } from "@citybuddy/shared";
import type { User as UserRow } from "@prisma/client";
import { divisionByCode } from "../../common/geo/districts";

/**
 * Prisma 行 → 跨端契约类型（snake_case → camelCase 只发生在这里）。
 *
 * **区中文名不入库**：库里只存 `home_district_code`（编码），
 * 中文名在响应边界用行政区划字典解析出来 —— 字典是唯一事实源，
 * 入库一份就多一处会漂移的地方。
 */
export function toUser(row: UserRow): User {
  return {
    id: row.id,
    nickname: row.nickname,
    avatarUrl: row.avatarUrl,
    creditScore: row.creditScore,
    status: row.status.toLowerCase() as User["status"],
    roles: row.roles as User["roles"],
    preferenceTags: row.preferenceTags as User["preferenceTags"],
    // ⚠️ 细分标签 = 用户**真正勾的那几个**（回显用）。
    // 只存类目的话，界面只能「按类目反推」→ 点了 1 个会摊成 4 个都选中。
    preferenceSubTags: row.preferenceSubTags,
    city: row.city,
    district: row.homeDistrictCode
      ? (divisionByCode(row.homeDistrictCode)?.name ?? null)
      : null,
    cityCode: row.homeCityCode,
    districtCode: row.homeDistrictCode,
  };
}
