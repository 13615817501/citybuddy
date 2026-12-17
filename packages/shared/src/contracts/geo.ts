import { z } from "zod";

/**
 * 行政区划（城市或区）。
 *
 * **为什么编码与展示名都要**：
 * - 编码（GB/T 2260）用于结构过滤与排序 —— 自由文本写法不一会漏配
 *   （「浦东」vs「浦东新区」vs「浦东新片区」）；
 * - 展示名用于界面 —— 人看的理由里出现「310115」是荒谬的。
 *
 * **为什么只有一份**：字典的唯一事实源在 `apps/api/src/common/geo/districts.ts`
 * （后端是 CommonJS + Nest，而 shared **只产出类型声明、不产出运行时 JS**，
 * 见那个文件里的同一段论证）。C 端**不复制**这份字典，
 * 而是通过 `GET /geo/districts` 取 —— 前端硬编码一份就会漂移。
 *
 * `cityCode` 为空即表示「这项本身是城市」；区域项的 `cityCode` 指向所属城市。
 */
export const AdministrativeDivisionSchema = z.object({
  /** GB/T 2260 行政区划代码 */
  code: z.string().regex(/^\d{6}$/, "行政区划代码必须是 6 位数字"),
  /** 展示用短名，与用户口语、种子数据一致（「浦东」而非「浦东新区」） */
  name: z.string().min(1).max(50),
  /** 行政区划正式名称 */
  fullName: z.string().min(1).max(50),
  /**
   * 所属城市代码；**城市本身没有上级，这一项为 `null`**。
   *
   * ⚠️ **是 `null` 而不是「缺省」** —— 字段恒定存在，
   * 前端不用判「有没有这个键」，防漂移测试也能直接断言字段集合。
   */
  cityCode: z
    .string()
    .regex(/^\d{6}$/)
    .nullable(),
});
export type AdministrativeDivision = z.infer<
  typeof AdministrativeDivisionSchema
>;

/** 行政区划列表（扁平，城市在前）。 */
export const AdministrativeDivisionListSchema = z.array(
  AdministrativeDivisionSchema,
);
export type AdministrativeDivisionList = z.infer<
  typeof AdministrativeDivisionListSchema
>;
