/**
 * 行政区划字典（GB/T 2260）。
 *
 * **为什么用编码而不是自由文本**：
 * - 自由文本写法不一会漏配（「浦东」vs「浦东新区」vs「浦东新片区」）；
 * - 编码可排序、可分组、可与其它城市对齐，跨城市时不用重做。
 *
 * **中文名列保留**：编码用于结构过滤与排序，中文名用于展示与 AI 理由文案
 * —— 人看的理由里出现「310115」是荒谬的。
 *
 * **为什么放在 apps/api 而不是 packages/shared**：
 * `@citybuddy/shared` **只产出类型声明、不产出运行时 JS**，
 * 而 `apps/api` 是 CommonJS 且 Nest 依赖 `emitDecoratorMetadata`（不能用 tsx 跑）——
 * 运行时 `require()` shared 的值**没有实现可 require**。所以 API 侧**不能**在运行时 import 它。
 *
 * ⚠️ 这里原来写着「等 `0009a` 让 shared 产出 `.d.ts` + JS 之后，再把它移过去」——
 * **那个前提不会兑现，别再等了**。0009a 实测后的决定是 `emitDeclarationOnly: true`，
 * **只发 `.d.ts`、一个 `.js` 都不发**：shared 是 `moduleResolution: bundler`，源码里是
 * 不带扩展名的相对导入，照发 ESM 在裸 Node 下必挂（`Cannot find module '.../contracts/common'`）；
 * 而三个消费方**没有一个**需要它的运行时 JS（api 全仓 `import type`、admin 走
 * `transpilePackages`、app 走 vite alias）。要让这份字典移进 shared，
 * 前置条件是**先把 shared 的模块格式改成能在裸 Node 下跑**（双格式产物或补扩展名），
 * 那是独立的一次改造，不属于 0009a 的范围（见 `openspec/changes/0009a-delivery/design.md` D4.1）。
 *
 * 前端不需要这份字典：C 端拿到的活动对象里已有中文名与编码；
 * 「选常住区」的区列表由 API 的 `GET /geo/districts` 提供。
 */

/** 行政区划（城市或区）。 */
export interface AdministrativeDivision {
  /** GB/T 2260 行政区划代码 */
  code: string;
  /** 展示用短名，与用户口语、种子数据一致（「浦东」而非「浦东新区」） */
  name: string;
  /** 行政区划正式名称 */
  fullName: string;
  /** 所属城市的代码；城市本身没有上级 */
  cityCode?: string;
  /**
   * 别名。
   * 功能区不是行政区，但它归属某个行政区 —— 「临港」是浦东新片区，归 `310115`。
   */
  aliases?: readonly string[];
}

/** 上海市。 */
export const SHANGHAI: AdministrativeDivision = {
  code: "310000",
  name: "上海",
  fullName: "上海市",
};

/**
 * 默认城市代码 —— 用户没识别到城市时用它兜底。
 *
 * 结构过滤里**城市是必选维度**，没有「城市为空 → 不过滤」这种漏配。
 * 本期只有上海；扩城市时这个默认值跟着产品走。
 */
export const DEFAULT_CITY_CODE = SHANGHAI.code;

/** 上海的 16 个区（GB/T 2260）。 */
export const SHANGHAI_DISTRICTS: readonly AdministrativeDivision[] = [
  { code: "310101", name: "黄浦", fullName: "黄浦区", cityCode: SHANGHAI.code },
  { code: "310104", name: "徐汇", fullName: "徐汇区", cityCode: SHANGHAI.code },
  { code: "310105", name: "长宁", fullName: "长宁区", cityCode: SHANGHAI.code },
  { code: "310106", name: "静安", fullName: "静安区", cityCode: SHANGHAI.code },
  { code: "310107", name: "普陀", fullName: "普陀区", cityCode: SHANGHAI.code },
  { code: "310109", name: "虹口", fullName: "虹口区", cityCode: SHANGHAI.code },
  { code: "310110", name: "杨浦", fullName: "杨浦区", cityCode: SHANGHAI.code },
  { code: "310112", name: "闵行", fullName: "闵行区", cityCode: SHANGHAI.code },
  { code: "310113", name: "宝山", fullName: "宝山区", cityCode: SHANGHAI.code },
  { code: "310114", name: "嘉定", fullName: "嘉定区", cityCode: SHANGHAI.code },
  {
    code: "310115",
    name: "浦东",
    fullName: "浦东新区",
    cityCode: SHANGHAI.code,
    aliases: ["浦东新区", "临港", "临港新片区"],
  },
  { code: "310116", name: "金山", fullName: "金山区", cityCode: SHANGHAI.code },
  { code: "310117", name: "松江", fullName: "松江区", cityCode: SHANGHAI.code },
  { code: "310118", name: "青浦", fullName: "青浦区", cityCode: SHANGHAI.code },
  { code: "310120", name: "奉贤", fullName: "奉贤区", cityCode: SHANGHAI.code },
  { code: "310151", name: "崇明", fullName: "崇明区", cityCode: SHANGHAI.code },
];

/** 全部字典项（城市在前）。 */
export const ALL_DIVISIONS: readonly AdministrativeDivision[] = [
  SHANGHAI,
  ...SHANGHAI_DISTRICTS,
];

const BY_CODE = new Map<string, AdministrativeDivision>(
  ALL_DIVISIONS.map((division) => [division.code, division]),
);

const BY_NAME = new Map<string, AdministrativeDivision>();
for (const division of ALL_DIVISIONS) {
  BY_NAME.set(division.name, division);
  BY_NAME.set(division.fullName, division);
  for (const alias of division.aliases ?? []) {
    BY_NAME.set(alias, division);
  }
}

/** 按编码查。查不到返回 undefined。 */
export function divisionByCode(
  code: string | null | undefined,
): AdministrativeDivision | undefined {
  if (!code) return undefined;
  return BY_CODE.get(code);
}

/** 按名称或别名查（精确匹配）。查不到返回 undefined。 */
export function divisionByName(
  name: string | null | undefined,
): AdministrativeDivision | undefined {
  if (!name) return undefined;
  return BY_NAME.get(name.trim());
}

/**
 * 区域名 → 行政区划编码。
 *
 * 查不到返回 `null` —— 调用方据此**丢弃该区约束**（只按城市过滤）并记一条告警，
 * 而不是拿自由文本去比对库里（那会静默漏配）。
 */
export function districtCodeOf(name: string | null | undefined): string | null {
  return divisionByName(name)?.code ?? null;
}

/**
 * 区域名 → 标准短名。
 *
 * 用来统一库里的写法（「浦东新区」归一成「浦东」），
 * 免得同一批区因为写法不同而分成两组。
 */
export function districtNameOf(name: string | null | undefined): string | null {
  return divisionByName(name)?.name ?? null;
}

/**
 * 城市名（或区名）→ 城市编码。
 *
 * 传区名时取它所属城市；传城市名时取它自己。查不到返回 `null`。
 */
export function cityCodeOf(name: string | null | undefined): string | null {
  const division = divisionByName(name);
  if (!division) return null;
  return division.cityCode ?? division.code;
}
