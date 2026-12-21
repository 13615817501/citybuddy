/**
 * 意图提取 —— 把自然语言 query 翻译成结构化过滤条件。
 *
 * 两套实现，输出同一个 `Intent` 形状：
 *   · 规则版（本文件，`extractIntentByRules`）—— 正则 + 关键词映射，作为基线与降级路径
 *   · LLM 版（`apps/ai-service` 的 `/discovery/intent`）—— tool use 约束结构化输出，线上用
 *
 * 形状一致是硬要求：评测器跑的是规则版，线上跑的是 LLM 版，
 * 两者若形状不同，对比表就失去意义（测的不是同一条链路）。
 *
 * 规则版已知短板（评测集里对应这几类难例）：
 *   · 中文数字预算（「人均一百左右」-> 抓不到）
 *   · 模糊量词（「便宜点」「左右」-> 抓不到）
 *   · 泛化描述（「能一起流汗」-> 推不出类别）
 *   · 隐含约束（「刚打完球，想坐着歇会儿」-> 只抓到后半句）
 */

import {
  DEFAULT_CITY_CODE,
  districtCodeOfInCity,
} from "../../../common/geo/districts";

export interface Intent {
  /**
   * 活动类别，语义由 `categoryMode` 决定（默认 `all`，即 AND）。
   *
   * 为什么是数组而不是单值：「既能吃饭又能玩桌游」需要同时满足两个类别。
   * 单值结构会把「两个都要」降级成「任选其一」，是错的。
   * 意图识别不到时为空数组（= 不按类别过滤）。
   */
  categories: string[];
  /**
   * 多个类别之间的关系。
   *   `all`（默认）—— 全部满足。用于「既要…又要…」
   *   `any`       —— 任一满足。用于「吃饭或者喝咖啡」
   */
  categoryMode?: "all" | "any";

  /**
   * 行政区划代码（GB/T 2260）—— **城市必选**，结构过滤用。
   *
   * 用户说「同城」就是同一个城市代码。识别不到具体城市时回落为
   * 建号时写入的默认城市（见 `DEFAULT_CITY_CODE`），
   * 不会有「城市为空导致不过滤」这种漏配 ——
   * 过滤层还会再兜一次底，缺省时同样按默认城市比。
   */
  cityCode?: string;

  /**
   * 行政区划代码（GB/T 2260）—— **区域可选**，结构过滤用。
   *
   * 识别到的区不在字典内时**丢弃该约束**（只按城市过滤）并记一条告警 ——
   * 拿自由文本去比对库里会静默漏配。
   */
  districtCode?: string;

  /**
   * 区域中文名 —— 展示与日志用，与 `districtCode` 对应。
   *
   * 保留中文名是因为理由文案与界面都要给人看；
   * 编码只用于过滤与排序。
   */
  district?: string;

  /** 预算上限（分）。未识别到硬数字时不设限 */
  budgetCents?: number;

  /**
   * 一天中的最早开始小时（含），0–23。
   *
   * **为什么是「小时」而不是绝对时间点**：
   * 「晚上」「下午」说的是**一天中的时段**，不是某个具体时刻。
   * 用户说「周末白天能去外面跑跑跳跳的」，指的是「活动在白天的时段开始」，
   * 与活动具体是这周六还是下周六无关。
   *
   * 早期版本用绝对时间点（`earliestAt` = 今天 18:00），后果是：
   * 库里活动都在未来几天，「今天 18:00 之前」这个条件把所有活动全过滤掉了
   * —— 评测里 q17（周末白天）期望召回 5 条户外活动，实际召回 0 条。
   */
  earliestHour?: number;
  /** 一天中的最晚开始小时（含），0–23 */
  latestHour?: number;

  /**
   * 绝对日期区间（ISO 日期串，如 "2026-11-14"）。
   *
   * 只有用户明确说了**具体日期**才填：「国庆」「下周五」「11 月 20 号」。
   * 「周末」这类相对日期**不填** —— 需要日历推理，规则做不可靠，
   * 且会让评测结果随运行日期漂移。这类交给语义通道（活动标题里就写着「周六」）。
   */
  dateFrom?: string;
  dateTo?: string;
}

/** 类别关键词映射 —— 规则版的「知识库」，LLM 版不需要这张表 */
/**
 * 类别关键词映射 —— 规则版的「知识库」，LLM 版不需要这张表。
 *
 * **收录标准**：只放「字面上就是类别名或类别同义词」的词
 * （羽毛球、篮球、运动、看展、露营、咖啡、桌游…）。
 *
 * **刻意不放**「流汗」「出片」「跑跑跳跳」「坐着歇会儿」这类需要语义推断的词 ——
 * 它们正是 LLM 版意图提取要解决的问题（评测集 q11/q16/q17/q20 在考这个）。
 * 把它们硬编码进正则会让评测集失去区分能力：
 * 规则版拿了分，就证明不了 LLM 版更强。
 */
const CATEGORY_RULES: Array<[RegExp, string]> = [
  [/羽毛球|羽球/, "SPORTS"],
  [/篮球/, "SPORTS"],
  [/飞盘/, "SPORTS"],
  [/骑行|单车/, "SPORTS"],
  [/夜跑|跑步|晨跑/, "SPORTS"],
  [/运动/, "SPORTS"],
  [/看展|展览|美术馆/, "CULTURE"],
  [/露营/, "OUTDOOR"],
  [/徒步|爬山/, "OUTDOOR"],
  [/city\s*walk|citywalk|散步|漫游|老建筑/i, "OUTDOOR"],
  [/手冲|咖啡/, "FOOD"],
  [/火锅/, "FOOD"],
  [/烧烤/, "FOOD"],
  [/探店|小酒馆|饭局|聚餐|一起吃|吃饭/, "FOOD"],
  [/剧本杀/, "BOARDGAME"],
  [/桌游/, "BOARDGAME"],
  [/自习|考研|学习/, "STUDY"],
];

/**
 * 硬上限标记 —— 只有出现这些词，预算才构成**排除条件**。
 *
 * 「人均一百左右」是模糊期望（≈100），「50元以内」是硬约束（≤50）。
 * 混为一谈会把本该命中的活动筛掉（评测 q05 就是这个坑）。
 */
const HARD_CAP_BEFORE = /不超过|不高于|不多于|最多|封顶|控制在/;
const HARD_CAP_AFTER = /以内|以下|封顶/;

/** 模糊量词 —— 出现这些词，预算只是软偏好，不做硬过滤。 */
const SOFT_QUANTIFIER = /左右|上下|差不多|大约/;

/**
 * 「晚上」的分界小时（18 点）。
 *
 * 「晚上/下班后」→ 开始时间 ≥ 18 点；「白天/下午/上午」→ 开始时间 ≤ 17 点。
 * 两者互补，同一条 query 不会同时命中。
 */
const EVENING_START_HOUR = 18;

/**
 * 中文数字 → 阿拉伯数字（预算解析用）。
 *
 * 覆盖到「百」就够了 —— 活动费用场景不会出现「千」级别。
 * 「三十」= 30，「一百」= 100，「两百」= 200。
 */
const CN_DIGITS: Record<string, number> = {
  零: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

/** 把「三十」「一百」「两百五」这类中文数字转成数值；不是数字则返回 undefined。 */
function parseChineseNumber(text: string): number | undefined {
  if (!text) return undefined;

  // 纯阿拉伯数字
  if (/^\d+$/.test(text)) return Number(text);

  // 十 / 二十 / 三十 / 十五
  if (text.includes("十")) {
    const [head, tail] = text.split("十");
    const tens = head ? CN_DIGITS[head] : undefined;
    const ones = tail ? CN_DIGITS[tail] : undefined;
    if (tens === undefined && ones === undefined) return undefined;
    return (tens ?? 1) * 10 + (ones ?? 0);
  }

  // 一百 / 两百 / 一百五十
  if (text.includes("百")) {
    const [head, tail] = text.split("百");
    const hundreds = CN_DIGITS[head];
    if (hundreds === undefined) return undefined;
    return hundreds * 100 + (tail ? (parseChineseNumber(tail) ?? 0) : 0);
  }

  // 单个数字字
  return CN_DIGITS[text];
}

/**
 * 提取预算上限（分）。
 *
 * 只在「硬上限」语义下才返回值：
 *   · 「50元以内」「不超过三十」「一百块以内」→ 有硬标记，返回上限
 *   · 「人均一百左右」「差不多50块」→ 模糊量词，**不返回**（否则会误杀本该命中的）
 *   · 「便宜点」「越少越好」→ 无数字，不返回，不猜
 */
function extractBudget(query: string): number | undefined {
  // 定位所有「数字 +（可选）货币单位」的候选
  const candidates: Array<{ value: number; index: number; end: number }> = [];

  for (const m of query.matchAll(/(\d+)\s*(元|块|rmb|¥)?/gi)) {
    candidates.push({
      value: Number(m[1]),
      index: m.index ?? 0,
      end: (m.index ?? 0) + m[0].length,
    });
  }

  for (const m of query.matchAll(
    /([零一二两三四五六七八九十百]+)\s*(元|块|rmb|¥)?/g,
  )) {
    const value = parseChineseNumber(m[1]);
    if (value === undefined) continue;
    candidates.push({
      value,
      index: m.index ?? 0,
      end: (m.index ?? 0) + m[0].length,
    });
  }

  for (const c of candidates) {
    // 数字前 6 个字里有没有硬上限标记（不超过三十 / 最多五十）
    const before = query.slice(Math.max(0, c.index - 6), c.index);
    // 数字后 4 个字里有没有硬上限标记（50元以内）
    const after = query.slice(c.end, c.end + 4);

    const isHard = HARD_CAP_BEFORE.test(before) || HARD_CAP_AFTER.test(after);
    if (!isHard) continue;

    // 同一子句里有模糊量词 → 降级为软偏好，不做硬过滤
    const clause = query.slice(
      Math.max(0, c.index - 8),
      Math.min(query.length, c.end + 6),
    );
    if (SOFT_QUANTIFIER.test(clause)) continue;

    return c.value * 100;
  }

  return undefined;
}

/**
 * 规则版意图提取。
 * @param query 用户原始输入
 * @param knownDistricts 库中已知的区域名（用于把「静安寺」映射到区域「静安」）
 * @param defaultCityCode 城市回落用的行政区划代码（用户没识别到城市时用）
 *
 * ## ⚠️ 区名只在**该城市内**匹配（0012）
 *
 * 上海有「浦东滨江」「徐汇滨江」（**地名**，不是行政区），
 * 杭州有**行政区「滨江」（330108）**。
 * 若按名字全局解析，「周末滨江羽毛球」（本指上海浦东）会被解析成杭州滨江，
 * 而用户的 `cityCode` 仍是上海 ⇒ 结构过滤「城市 + 区域」同时生效
 * ⇒ **上海的活动被全部滤掉**。
 *
 * 因此区名解析**必须限定在用户所在城市内** ⇒
 * {@link districtCodeOfInCity}（**AI 路径与规则路径共用这一个函数** ——
 * 两者若各写一份，用户会看到「AI 能识别、规则版识别不了」的诡异差异）。
 *
 * 查不到就**丢弃区约束、只按城市过滤**（沿用规格里已有的「区域取值非法」降级路径）。
 */
export function extractIntentByRules(
  query: string,
  knownDistricts: string[],
  defaultCityCode: string = DEFAULT_CITY_CODE,
): Intent {
  const intent: Intent = { categories: [], cityCode: defaultCityCode };

  const budget = extractBudget(query);
  if (budget !== undefined) intent.budgetCents = budget;

  // 区名匹配：**先按城市过滤**，再在剩下的候选里找。
  //
  // ⚠️ 「先找后过滤」是错的：同名区会跨城命中（见函数注释）。
  const cityDistricts = knownDistricts.filter(
    (d) => districtCodeOfInCity(d, defaultCityCode) !== null,
  );
  const district = cityDistricts.find((d) => query.includes(d));
  if (district) {
    const code = districtCodeOfInCity(district, defaultCityCode);
    if (code) {
      intent.district = district;
      intent.districtCode = code;
    }
    // 查不到编码 → 丢弃该区约束（只按城市过滤），不拿自由文本去比对库里
  }

  // 类别语义：「既…又…」「都要」是 AND，「或者」「或」是 ANY。
  // 「既能吃饭又能玩桌游」→ categories=[FOOD, BOARDGAME], mode=all
  // 「吃饭或者喝咖啡」    → categories=[FOOD], mode=any
  const isAny = /或者|或是|都行|均可|或$/.test(query);
  intent.categoryMode = isAny ? "any" : "all";

  for (const [pattern, category] of CATEGORY_RULES) {
    if (pattern.test(query) && !intent.categories.includes(category)) {
      intent.categories.push(category);
    }
  }

  if (/晚上|夜里|傍晚|下班后/.test(query))
    intent.earliestHour = EVENING_START_HOUR;
  if (/白天|下午|上午/.test(query)) intent.latestHour = EVENING_START_HOUR - 1;

  return intent;
}

/**
 * 刻意**不**把「周末」「国庆」这类相对日期转成硬日期区间：
 *   · 需要日历推理（下一个周一是哪天、下个国庆是哪天），规则做不可靠，LLM 才做得准
 *   · 且会让评测结果随运行日期漂移，不可复现
 * 相对日期交给语义通道处理（活动标题里就写着「周六」「羽毛球新手局」）。
 */
