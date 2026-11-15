"""文本解析：中文数字、金额上下文、理由里的数值抽取。

意图提取与理由生成都要回答同一个问题 ——「这个数值在原文/候选数据里能不能核对」。
两处各写一套正则必然漂移，所以解析规则集中在这里。
"""

from __future__ import annotations

import re
from dataclasses import dataclass

#: 中文数字（口语里「两」=2）。
CN_DIGITS: dict[str, int] = {
    "零": 0,
    "〇": 0,
    "一": 1,
    "二": 2,
    "两": 2,
    "三": 3,
    "四": 4,
    "五": 5,
    "六": 6,
    "七": 7,
    "八": 8,
    "九": 9,
}

#: 中文数量单位。
CN_UNITS: dict[str, int] = {"十": 10, "百": 100, "千": 1000}

#: 数字 token：阿拉伯数字优先，中文数字次之。
NUMBER_PATTERN = re.compile(r"\d+(?:\.\d+)?|[零〇一二两三四五六七八九十百千]+")

#: 数字后紧跟的货币单位（长的排前面，「块钱」要先于「块」匹配）。
CURRENCY_AFTER: tuple[str, ...] = ("块钱", "rmb", "元", "块", "¥", "￥", "$")

#: 数字前紧挨着的**硬上限**标记。
#:
#: 只有出现这些词，预算才构成**排除条件**：
#: 「50元以内」「不超过三十」是硬上限；「人均一百左右」是模糊期望。
#: 与 apps/api 的 `retrieval/intent.ts` 的 `HARD_CAP_BEFORE` 同一套词。
HARD_CAP_BEFORE: tuple[str, ...] = (
    "不超过",
    "不高于",
    "不多于",
    "最多",
    "封顶",
    "控制在",
)

#: 数字后紧挨着的**硬上限**标记。
HARD_CAP_AFTER: tuple[str, ...] = ("以内", "以下", "封顶")

#: 模糊量词 —— 出现这些词，预算只是软期望，不构成排除条件。
SOFT_BUDGET_QUANTIFIER = re.compile(r"左右|上下|差不多|大约")

#: 数字后紧跟的距离单位。
DISTANCE_AFTER: tuple[str, ...] = ("公里", "千米", "km", "KM", "米", "m")

#: query 里提到预算的说法（决定理由能不能出现价格）。
BUDGET_MENTION = re.compile(
    r"元|块钱|块|¥|￥|rmb|预算|价格|费用|花费|人均|收费|多少钱|便宜|划算|免单",
    re.IGNORECASE,
)

#: query 里提到距离的说法。`米` 必须带数字，否则「羽毛球」会误命中。
DISTANCE_MENTION = re.compile(
    r"距离|多远|附近|周边|步行|公里|千米|km|\d+\s*米|顺路|地铁",
    re.IGNORECASE,
)

#: 理由里的价格说法（数字 + 货币单位）。
PRICE_MENTION = re.compile(r"\d+(?:\.\d+)?\s*(?:块钱|rmb|元|块|¥|￥|\$)", re.IGNORECASE)


@dataclass(frozen=True)
class NumberToken:
    """一个数字在原文中的位置与取值。"""

    value: float
    start: int
    end: int
    text: str
    is_chinese: bool


def parse_chinese_number(text: str) -> int | None:
    """把「三十」「一百」「十五」转成整数；无法解析返回 None。"""
    section = 0
    number = 0
    seen = False
    for ch in text:
        if ch in CN_DIGITS:
            number = CN_DIGITS[ch]
            seen = True
        elif ch in CN_UNITS:
            section += (number if number else 1) * CN_UNITS[ch]
            number = 0
            seen = True
        else:
            return None
    if not seen:
        return None
    return section + number


def iter_number_tokens(text: str) -> list[NumberToken]:
    """扫出文本里所有数字 token（含中文数字）。"""
    tokens: list[NumberToken] = []
    for match in NUMBER_PATTERN.finditer(text):
        raw = match.group(0)
        if raw[0].isascii():
            value: float | None = float(raw)
        else:
            parsed = parse_chinese_number(raw)
            value = None if parsed is None else float(parsed)
        if value is None:
            continue
        tokens.append(
            NumberToken(
                value=value,
                start=match.start(),
                end=match.end(),
                text=raw,
                is_chinese=not raw[0].isascii(),
            )
        )
    return tokens


def _context_after(text: str, token: NumberToken, width: int = 3) -> str:
    return text[token.end : token.end + width]


def _context_before(text: str, token: NumberToken, width: int = 5) -> str:
    return text[max(0, token.start - width) : token.start]


def extract_budget_cents(query: str) -> int | None:
    """从 query 里提取预算**硬上限**（分）。

    只有带**硬上限标记**的数字才算上限 —— 「50元以内」「不超过三十」「封顶五十」；
    「人均一百左右」「便宜点」只是软期望，**不算**上限（返回 None）。

    与 apps/api 的 `retrieval/intent.ts` 的 `extractBudget` 是同一套规则：
    评测器跑规则版、线上跑 LLM 版，两边不一致对比表就失去意义。
    """
    for token in iter_number_tokens(query):
        before = _context_before(query, token, width=6)
        after = _context_after(query, token, width=4)
        is_hard = any(marker in before for marker in HARD_CAP_BEFORE) or any(
            marker in after for marker in HARD_CAP_AFTER
        )
        if not is_hard:
            continue
        # 同一子句里有模糊量词 → 软偏好，不做硬过滤
        clause = query[max(0, token.start - 8) : min(len(query), token.end + 6)]
        if SOFT_BUDGET_QUANTIFIER.search(clause):
            continue
        return round(token.value * 100)
    return None


def has_soft_budget_marker(query: str) -> bool:
    """query 里是否出现模糊量词（「左右」「上下」「差不多」「大约」）。

    这类预算说法是**期望值**而不是上限，不构成排除条件 ——
    用来拦住模型给出一个「人均一百左右 → 10000」的硬上限。
    """
    return SOFT_BUDGET_QUANTIFIER.search(query) is not None


def mentions_budget(query: str) -> bool:
    """query 是否提到了预算（决定理由里能不能出现价格）。"""
    return BUDGET_MENTION.search(query) is not None


def mentions_distance(query: str) -> bool:
    """query 是否提到了距离（决定理由里能不能出现距离）。"""
    return DISTANCE_MENTION.search(query) is not None


def find_price_tokens(text: str) -> list[NumberToken]:
    """找出文本里充当「价格」的数字（后面紧跟货币单位）。"""
    found: list[NumberToken] = []
    for token in iter_number_tokens(text):
        after = _context_after(text, token)
        if any(after.startswith(unit) for unit in CURRENCY_AFTER):
            found.append(token)
    return found


def find_distance_tokens(text: str) -> list[NumberToken]:
    """找出文本里充当「距离」的数字（后面紧跟距离单位）。"""
    found: list[NumberToken] = []
    for token in iter_number_tokens(text):
        after = _context_after(text, token)
        if any(after.startswith(unit) for unit in DISTANCE_AFTER):
            found.append(token)
    return found


def extract_numeric_claims(text: str) -> list[float]:
    """抽出文本里所有「可核对」的数值断言。

    规则：
    - 阿拉伯数字全部保留（价格、人数、距离、时间点都算）；
    - 中文数字只在长度 ≥2（「五十」）或紧跟单位（「十元」）时保留，
      否则「一起」「一下」这类词会被误当成数字 1。
    """
    claims: list[float] = []
    for token in iter_number_tokens(text):
        if not token.is_chinese:
            claims.append(token.value)
            continue
        after = _context_after(text, token)
        has_unit = any(
            after.startswith(unit)
            for unit in (*CURRENCY_AFTER, *DISTANCE_AFTER, "个人", "人", "位", "个")
        )
        if len(token.text) >= 2 or has_unit:
            claims.append(token.value)
    return claims


#: JSON 代码块的围栏 —— ```json … ```。
_JSON_FENCE = re.compile(r"^```[a-zA-Z0-9_-]*[ \t]*\n(.*?)\n?```\s*$", re.DOTALL)


def strip_json_fence(text: str) -> str:
    """剥掉 ```json … ``` 的围栏，只留里面的 JSON 文本。

    模型被要求「只输出一段 JSON」时，经常**自带代码块围栏**（提示词里给了例子就会这样）。
    不剥掉的话 `json.loads` 直接炸 —— 而炸的位置往往在降级路径的前一步，
    表现是「接口 200 但理由全变成规则文案」，很难一眼看出原因。
    """
    stripped = text.strip()
    match = _JSON_FENCE.match(stripped)
    if match:
        return match.group(1).strip()
    return stripped
