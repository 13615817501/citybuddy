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
 * 那是独立的一次改造，不属于 0009a 的范围（见 `openspec/changes/archive/2026-12-17-0009a-delivery/design.md` D4.1）。
 *
 * 前端不需要这份字典：C 端拿到的活动对象里已有中文名与编码；
 * 「选常住区」的区列表由 API 的 `GET /geo/districts` 提供。
 *
 * ## 多城市（0012）
 *
 * 字典改**表驱动**（`CITIES`）：加一个城市 = 加一段数据，**不改任何引用点**。
 * 但**对外的形状不变** —— 仍是**扁平数组、城市在前**：
 * 前端 `district-sheet.vue` 的分组逻辑
 * （`filter(d => !d.cityCode)` 取城市、`filter(d => d.cityCode === city.code)` 取辖区）
 * **已经假设了这个形状**，改成分组结构会让前端与契约双改，而扁平形状本来就够用。
 *
 * ## ⚠️ 区名会重名 —— 这是多城市下最容易踩的坑
 *
 * 上海有「浦东滨江」「徐汇滨江」（**地名**，不是行政区），
 * 杭州有**行政区「滨江」（330108）**。
 * 若按名字全局解析，「周末滨江羽毛球」（本指上海浦东）会被解析成杭州滨江，
 * 而用户的 `cityCode` 仍是上海 ⇒ 结构过滤「城市 + 区域」同时生效
 * ⇒ **上海的活动被全部滤掉**。
 *
 * 因此区名解析**必须限定在用户所在城市内** ⇒
 * {@link districtCodeOfInCity}（AI 路径与规则路径**共用这一个函数**）。
 * 查不到就**丢弃区约束、只按城市过滤**（沿用规格里已有的「区域取值非法」降级路径）。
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

/** 杭州市。 */
export const HANGZHOU: AdministrativeDivision = {
  code: "330100",
  name: "杭州",
  fullName: "杭州市",
};

/**
 * 默认城市代码 —— 用户没识别到城市时用它兜底。
 *
 * 结构过滤里**城市是必选维度**，没有「城市为空 → 不过滤」这种漏配。
 *
 * ⚠️ **默认值仍是上海**（0012 的决定）：改默认值会**改变现有部署的行为**
 * —— `User.homeCityCode` 为空的老用户会被划到杭州，那是**破坏性变更**且没有理由。
 * 杭州用户**建号时选杭州**即可（`homeCityCode` 优先于默认值）。
 * 真要改默认值，走 `DEFAULT_CITY_CODE` 环境变量（`app.config.ts`），
 * **不靠改这里的常量**。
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

/**
 * 杭州的 13 个区（GB/T 2260）。
 *
 * ⚠️ **「滨江」（330108）是行政区名** —— 与上海「浦东滨江」「徐汇滨江」这类**地名**同名。
 * 这正是 {@link districtCodeOfInCity} 存在的理由（见文件头的「区名会重名」）。
 */
export const HANGZHOU_DISTRICTS: readonly AdministrativeDivision[] = [
  { code: "330102", name: "上城", fullName: "上城区", cityCode: HANGZHOU.code },
  { code: "330105", name: "拱墅", fullName: "拱墅区", cityCode: HANGZHOU.code },
  { code: "330106", name: "西湖", fullName: "西湖区", cityCode: HANGZHOU.code },
  { code: "330108", name: "滨江", fullName: "滨江区", cityCode: HANGZHOU.code },
  { code: "330109", name: "萧山", fullName: "萧山区", cityCode: HANGZHOU.code },
  { code: "330110", name: "余杭", fullName: "余杭区", cityCode: HANGZHOU.code },
  { code: "330113", name: "临平", fullName: "临平区", cityCode: HANGZHOU.code },
  { code: "330114", name: "钱塘", fullName: "钱塘区", cityCode: HANGZHOU.code },
  { code: "330111", name: "富阳", fullName: "富阳区", cityCode: HANGZHOU.code },
  { code: "330112", name: "临安", fullName: "临安区", cityCode: HANGZHOU.code },
  { code: "330122", name: "桐庐", fullName: "桐庐县", cityCode: HANGZHOU.code },
  { code: "330127", name: "淳安", fullName: "淳安县", cityCode: HANGZHOU.code },
  { code: "330182", name: "建德", fullName: "建德市", cityCode: HANGZHOU.code },
];

/**
 * 受支持的城市（表驱动 —— 加城市 = 加一段数据）。
 *
 * ⚠️ 顺序即**默认展示顺序**（`GET /geo/districts` 按这个顺序返回）。
 */
export const CITIES: readonly {
  division: AdministrativeDivision;
  districts: readonly AdministrativeDivision[];
}[] = [
  { division: SHANGHAI, districts: SHANGHAI_DISTRICTS },
  { division: HANGZHOU, districts: HANGZHOU_DISTRICTS },
];

/** 全部字典项（城市在前）。 */
export const ALL_DIVISIONS: readonly AdministrativeDivision[] = CITIES.flatMap(
  (city) => [city.division, ...city.districts],
);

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

/**
 * 某个城市下的区名 → 区划条目。
 *
 * **按城市建立独立索引** —— 这是多城市下区名解析的正确入口。
 * 注意杭州的「滨江」与上海的「浦东滨江」**不冲突**（后者不是行政区名），
 * 但**两个城市各有一个叫「滨江」的区**时就会冲突 ⇒ 必须按城市切。
 */
const BY_NAME_IN_CITY = new Map<string, Map<string, AdministrativeDivision>>();
for (const city of CITIES) {
  const index = new Map<string, AdministrativeDivision>();
  for (const district of city.districts) {
    index.set(district.name, district);
    index.set(district.fullName, district);
    for (const alias of district.aliases ?? []) {
      index.set(alias, district);
    }
  }
  BY_NAME_IN_CITY.set(city.division.code, index);
}

/** 按编码查。查不到返回 undefined。 */
export function divisionByCode(
  code: string | null | undefined,
): AdministrativeDivision | undefined {
  if (!code) return undefined;
  return BY_CODE.get(code);
}

/** 按名称或别名查（**全局**，精确匹配）。查不到返回 undefined。 */
export function divisionByName(
  name: string | null | undefined,
): AdministrativeDivision | undefined {
  if (!name) return undefined;
  return BY_NAME.get(name.trim());
}

/**
 * 区域名 → 行政区划编码（**全局**）。
 *
 * ⚠️ **多城市下不要用这个函数解析意图里的区名** —— 它不区分城市，
 * 「滨江」会解析成杭州滨江（`330108`），把上海用户的候选全滤掉。
 * 意图提取请用 {@link districtCodeOfInCity}。
 *
 * 这个函数保留给**「按名字查它属于哪座城」**这类与用户所在城市无关的场景
 * （如 seed 的城市反查、广场按城市名过滤）。
 */
export function districtCodeOf(name: string | null | undefined): string | null {
  return divisionByName(name)?.code ?? null;
}

/**
 * ⚠️ **多城市的核心函数**：区域名 → 行政区划编码，**只在该城市内匹配**。
 *
 * 查不到返回 `null` —— 调用方据此**丢弃该区约束**（只按城市过滤）并记一条告警，
 * 而不是拿自由文本去比对库里（那会静默漏配）。
 *
 * **AI 路径与规则路径都必须调它** —— 两者若各写一份，
 * 用户会看到「AI 能识别、规则版识别不了」的诡异差异（规则版是 AI 挂掉时的降级路径）。
 */
export function districtCodeOfInCity(
  name: string | null | undefined,
  cityCode: string | null | undefined,
): string | null {
  if (!name || !cityCode) return null;
  const index = BY_NAME_IN_CITY.get(cityCode);
  if (!index) return null;
  return index.get(name.trim())?.code ?? null;
}

/**
 * 区名 → 标准短名（**在该城市内**）。
 *
 * 用来统一库里的写法（「浦东新区」归一成「浦东」），
 * 免得同一批区因为写法不同而分成两组。
 *
 * ⚠️ 与 {@link districtCodeOfInCity} 同理，**按城市解析**。
 */
export function districtNameOfInCity(
  name: string | null | undefined,
  cityCode: string | null | undefined,
): string | null {
  if (!name || !cityCode) return null;
  const index = BY_NAME_IN_CITY.get(cityCode);
  if (!index) return null;
  return index.get(name.trim())?.name ?? null;
}

/**
 * 区域名 → 标准短名（**全局**）。
 *
 * 保留给与用户所在城市无关的场景（seed 的区名归一）。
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

/**
 * **区编码 → 所属城市编码**。
 *
 * 传城市自身的编码时返回它自己。
 * ⚠️ **别名区也对**：「临港」是浦东的别名，但库里存的是**编码** `310115`，
 * 所以按编码反查天然没有别名歧义。
 */
export function cityCodeOfDistrict(
  districtCode: string | null | undefined,
): string | null {
  const division = divisionByCode(districtCode);
  if (!division) return null;
  return division.cityCode ?? division.code;
}

/** 某个城市及其全部区域（**扁平，城市在前**）。查不到该城市时返回空数组。 */
export function divisionsOfCity(
  cityCode: string | null | undefined,
): AdministrativeDivision[] {
  if (!cityCode) return [];
  const city = CITIES.find((c) => c.division.code === cityCode);
  if (!city) return [];
  return [city.division, ...city.districts];
}
