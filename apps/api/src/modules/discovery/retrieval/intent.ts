/**
 * 意图提取 —— 把自然语言 query 翻译成结构化过滤条件。
 *
 * 当前是**规则版**（正则 + 关键词映射），作为基线与 LLM 版的对照组。
 * 生产实现应由 AI 服务用 LLM（tool use 约束结构化输出）产出同样形状的 Intent，
 * 调用方只需替换本模块的实现 —— 接口形状保持不变即可无缝切换。
 *
 * 规则版已知短板（评测集里对应这几类难例）：
 *   · 中文数字预算（「人均一百左右」-> 抓不到）
 *   · 模糊量词（「便宜点」「左右」-> 抓不到）
 *   · 泛化描述（「能一起流汗」-> 推不出类别）
 *   · 隐含约束（「刚打完球，想坐着歇会儿」-> 只抓到后半句）
 */

export interface Intent {
  category?: string;
  district?: string;
  /** 预算上限（分）。未识别到时不设限 */
  budgetCents?: number;
  /** 期望的最早开始时间（ISO） */
  earliestAt?: string;
  /** 期望的最晚开始时间（ISO） */
  latestAt?: string;
}

/** 类别关键词映射 —— 规则版的「知识库」，LLM 版不需要这张表 */
const CATEGORY_RULES: Array<[RegExp, string]> = [
  [/羽毛球|羽球/, "SPORTS"],
  [/篮球/, "SPORTS"],
  [/飞盘/, "SPORTS"],
  [/骑行|单车/, "SPORTS"],
  [/夜跑|跑步|晨跑/, "SPORTS"],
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

const BUDGET_PATTERN = /(\d+)\s*(元|块|rmb|¥)/i;

/**
 * 规则版意图提取。
 * @param query 用户原始输入
 * @param knownDistricts 库中已知的区域名（用于把「静安寺」映射到区域「静安」）
 */
export function extractIntentByRules(
  query: string,
  knownDistricts: string[],
): Intent {
  const intent: Intent = {};

  const budgetMatch = query.match(BUDGET_PATTERN);
  if (budgetMatch) {
    intent.budgetCents = Number(budgetMatch[1]) * 100;
  }

  const district = knownDistricts.find((d) => query.includes(d));
  if (district) intent.district = district;

  for (const [pattern, category] of CATEGORY_RULES) {
    if (pattern.test(query)) {
      intent.category = category;
      break;
    }
  }

  if (/晚上|夜里|傍晚|下班后/.test(query)) intent.earliestAt = startOfEvening();
  if (/白天|下午|上午/.test(query)) intent.latestAt = endOfDaylight();

  return intent;
}

/**
 * 刻意**不**把「周末」「国庆」这类相对日期转成硬时间区间：
 *   · 需要日历推理（下一个周一是哪天、下个国庆是哪天），规则做不可靠，LLM 才做得准
 *   · 且会让评测结果随运行日期漂移，不可复现
 * 相对日期交给语义通道处理（活动标题里就写着「周六」「羽毛球新手局」）。
 */
function startOfEvening(): string {
  const now = new Date();
  const evening = new Date(now);
  evening.setHours(18, 0, 0, 0);
  return evening.toISOString();
}

function endOfDaylight(): string {
  const now = new Date();
  const end = new Date(now);
  end.setHours(18, 0, 0, 0);
  return end.toISOString();
}
