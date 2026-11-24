/**
 * 合规规则层 —— 内置静态词库与联系方式形态。
 *
 * **这一层必须留在业务后端**（design.md D1）：
 * 它是纯本地字符串匹配，没有网络依赖、没有超时、没有模型抽风的可能 ——
 * 只有这样才有「AI 挂了也拦得住」的确定性。
 *
 * **词库不落库**：运营维护敏感词库是 `trust-safety` 的 T2，归 `0007`。
 * 本次用代码里的静态词表；`0007` 把它搬进表时，**规则层的接口不变**
 * （它只认「一组词 + 一组正则」）。
 *
 * **误伤是这里最需要防的事**：直接拦「微信」会把
 * 「活动结束后在微信群里通知集合」这种正常描述一起拦掉，
 * 用户发不出局就会干脆不用这个功能。所以分三档：
 *
 * 1. **硬命中**：本身就违规的词（赌博 / 招嫖 / 毒品…）—— 单独出现即拦；
 * 2. **联系方式形态**：像微信号、手机号、邮箱、网址 —— 出现即拦（绕过平台的典型形态）；
 * 3. **引流组合**：引流词 + 引流动作邻近出现 —— 才拦（`加微信` 拦，`微信群通知` 不拦）。
 */

/** 违规分类 —— 与 `packages/shared` 的 `SensitiveWord.category` 同一套取值。 */
export type ModerationCategory =
  "porn" | "gamble" | "drug" | "traffic" | "other";

/**
 * 运营词库的分类取值（**小写**，与 `packages/shared` 契约一致）。
 *
 * ⚠️ **数据库枚举是大写**（`PORN` / `GAMBLE` / …）——
 * 两套取值长得一样但大小写不同，转换走下面两个函数，**不要用 `as never` 糊过去**
 * （那会把类型不兼容藏起来，直到运行时才炸）。
 */
export const SENSITIVE_WORD_CATEGORIES: readonly ModerationCategory[] = [
  "porn",
  "gamble",
  "drug",
  "traffic",
  "other",
];

/** 库的枚举（大写）→ 规则层分类（小写）；不认识的值返回 `null`。 */
export function fromDbCategory(value: string): ModerationCategory | null {
  const lower = value.toLowerCase();
  return SENSITIVE_WORD_CATEGORIES.includes(lower as ModerationCategory)
    ? (lower as ModerationCategory)
    : null;
}

/** 运营传入的分类（小写）→ 库的枚举（大写）；不认识的值返回 `null`。 */
export function toDbCategory(value: string): string | null {
  const lower = value.toLowerCase();
  return SENSITIVE_WORD_CATEGORIES.includes(lower as ModerationCategory)
    ? lower.toUpperCase()
    : null;
}

/** 硬命中词：本身就违规，单独出现即拦。 */
export const HARD_BLOCKED_WORDS: ReadonlyArray<{
  word: string;
  category: ModerationCategory;
}> = [
  { word: "赌博", category: "gamble" },
  { word: "博彩", category: "gamble" },
  { word: "赌钱", category: "gamble" },
  { word: "赌局", category: "gamble" },
  { word: "百家乐", category: "gamble" },
  { word: "六合彩", category: "gamble" },
  { word: "时时彩", category: "gamble" },
  { word: "私彩", category: "gamble" },
  { word: "彩票代投", category: "gamble" },
  { word: "网络赌博", category: "gamble" },
  { word: "网上赌博", category: "gamble" },
  { word: "招嫖", category: "porn" },
  { word: "卖淫", category: "porn" },
  { word: "嫖娼", category: "porn" },
  { word: "约炮", category: "porn" },
  { word: "裸聊", category: "porn" },
  { word: "陪睡", category: "porn" },
  { word: "冰毒", category: "drug" },
  { word: "海洛因", category: "drug" },
  { word: "摇头丸", category: "drug" },
  { word: "毒品代购", category: "drug" },
  { word: "卖药", category: "drug" },
];

/**
 * 联系方式形态 —— 出现即判引流。
 *
 * 「微信号形态」的正则刻意要求**后面跟着 5 位以上的账号字符**：
 * 这样「活动结束后在微信群里通知集合」不会命中（后面是中文，不是账号），
 * 而「加微信 abc123」会。
 */
export const CONTACT_PATTERNS: ReadonlyArray<{
  label: string;
  pattern: RegExp;
}> = [
  {
    label: "微信号",
    pattern:
      /(?:微信|weixin|wechat|vx|v信|威信|薇信|加v)\s*(?:号)?\s*[:：=]?\s*[a-zA-Z0-9_-]{5,}/i,
  },
  { label: "QQ号", pattern: /qq\s*(?:号)?\s*[:：=]?\s*\d{5,}/i },
  { label: "手机号", pattern: /(?<!\d)1[3-9]\d{9}(?!\d)/ },
  {
    label: "邮箱",
    pattern: /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/,
  },
  { label: "网址", pattern: /(?:https?:\/\/|www\.)[^\s，。；、]+/i },
];

/**
 * 引流词 —— 单独出现**不拦**，要与引流动作邻近才拦。
 *
 * 不含「电话 / 手机号 / 邮箱」：那些由 `CONTACT_PATTERNS` 负责
 * （真出现了号码就该拦，光出现「电话」两个字不该拦）。
 */
export const TRAFFIC_KEYWORDS: readonly string[] = [
  "微信",
  "weixin",
  "wechat",
  "vx",
  "v信",
  "威信",
  "薇信",
  "加v",
  "qq",
  "扣扣",
  "二维码",
  "扫码",
  "加好友",
  "私信",
  "私聊",
];

/**
 * 单独出现即判引流的词。
 *
 * 「私信 / 私聊」本身就是引流动作 —— 平台内没有聊天入口（PRD 硬约束），
 * 文案里出现这两个词只可能是想把用户引到站外。
 */
export const SELF_SUFFICIENT_TRAFFIC_KEYWORDS: readonly string[] = [
  "私信",
  "私聊",
];

/** 引流动作 —— 与引流词邻近出现才判引流。 */
export const TRAFFIC_ACTIONS: readonly string[] = [
  "加",
  "私",
  "联系",
  "进群",
  "入群",
  "拉群",
  "滴滴",
];

/** 引流词与动作的最大间隔（字符数）。 */
const TRAFFIC_PROXIMITY = 8;

/** 规则层的判定结果。 */
export interface RuleMatch {
  /** 命中的词或形态（用于回给用户看「命中了什么」） */
  hits: string[];
  /** 命中的分类 */
  categories: ModerationCategory[];
}

/** 文本里所有出现位置（**忽略大小写** —— 「QQ」「qq」「Wx」都算命中）。 */
function occurrences(text: string, needle: string): number[] {
  const positions: number[] = [];
  const pattern = new RegExp(escapeRegExp(needle), "gi");
  for (;;) {
    const match = pattern.exec(text);
    if (!match) return positions;
    positions.push(match.index);
    if (match.index === pattern.lastIndex) pattern.lastIndex += 1;
  }
}

/** 转义正则元字符 —— 词表里将来可能出现 `+`、`.` 之类的字符。 */
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * 来自**运营维护的词库**的额外硬命中词。
 *
 * 与代码里的静态词表同形 —— 单独出现即拦。
 */
export interface ExtraBlockedWord {
  word: string;
  category: ModerationCategory;
}

/**
 * 规则层判定：这段文本有没有违规。
 *
 * 三档依次检查（硬命中 → 联系方式形态 → 引流组合），
 * 命中任何一档就返回结果。
 *
 * ⚠️ **`extraWords` 是运营配的词库**（来自 `sensitive_words` 表）：
 * 它们按**硬命中**处理（单独出现即拦），不是「引流组合」——
 * 运营是明确知道这个词违规才加进来的；组合规则是为「通用关键词 + 动作」
 * 的语境设计的，套到具体词上反而会**漏检**。
 *
 * ⚠️ **静态词表不搬进表** —— 它是**保底**：AI 挂了也拦得住、
 * 纯本地匹配没有超时。词库读不到时降级为「只查静态表」，
 * 保底那层永远在（见 `moderation.service.ts`）。
 */
export function matchSensitiveWords(
  text: string,
  extraWords: readonly ExtraBlockedWord[] = [],
): RuleMatch {
  if (!text) return { hits: [], categories: [] };

  const hits: string[] = [];
  const categories: ModerationCategory[] = [];

  const add = (hit: string, category: ModerationCategory): void => {
    if (!hits.includes(hit)) hits.push(hit);
    if (!categories.includes(category)) categories.push(category);
  };

  // 0) 运营词库里的硬命中词（**先判** —— 运营配的词优先级最高）
  for (const { word, category } of extraWords) {
    if (word && text.includes(word)) add(word, category);
  }

  // 1) 硬命中词
  for (const { word, category } of HARD_BLOCKED_WORDS) {
    if (text.includes(word)) add(word, category);
  }

  // 2) 联系方式形态
  for (const { label, pattern } of CONTACT_PATTERNS) {
    if (pattern.test(text)) add(label, "traffic");
  }

  // 3) 引流组合：引流词 + 引流动作邻近
  for (const keyword of TRAFFIC_KEYWORDS) {
    if (SELF_SUFFICIENT_TRAFFIC_KEYWORDS.includes(keyword)) {
      if (occurrences(text, keyword).length > 0) add(keyword, "traffic");
      continue;
    }
    for (const keywordAt of occurrences(text, keyword)) {
      const keywordEnd = keywordAt + keyword.length;
      for (const action of TRAFFIC_ACTIONS) {
        for (const actionAt of occurrences(text, action)) {
          // 动作落在引流词**内部**不算 —— 「私信」里的「私」是词的一部分，
          // 不是「私」+「信」两个独立词。
          if (actionAt >= keywordAt && actionAt < keywordEnd) continue;
          const distance =
            actionAt < keywordAt
              ? keywordAt - (actionAt + action.length)
              : actionAt - keywordEnd;
          if (distance <= TRAFFIC_PROXIMITY) {
            add(`${keyword}（引流）`, "traffic");
          }
        }
      }
    }
  }

  return { hits, categories };
}
