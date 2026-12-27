import { describe, expect, it } from "vitest";
import {
  adoptAiCopywriting,
  friendlyDate,
  parseYmd,
  phoneErrorText,
  startTimeInFuture,
} from "@/utils/create-view";

/**
 * `friendlyDate`的展示层单测（2026-12-19随 UI对齐抽出）。
 *
 * ⚠️ **固定 `now`**：跨年判断依赖「今年是哪一年」，测试必须显式传入 now
 * 才可复现，否则跑测试那天的日期变了断言就崩。
 *
 * ⚠️这里的日历基础：2026-12-19是**周六**。
 */
const NOW = new Date(2026, 11, 19); //2026-12-19（周六）

describe("parseYmd", () => {
  it("合法 YYYY-MM-DD解析成本地 Date（不差一天）", () => {
    const d = parseYmd("2026-12-19");
    expect(d).not.toBeNull();
    expect(d!.getFullYear()).toBe(2026);
    expect(d!.getMonth()).toBe(11);
    expect(d!.getDate()).toBe(19);
    //必须本地零点 ——不是 UTC的前一天/后一天
    expect(d!.getHours()).toBe(0);
  });

  it("前后空白容忍", () => {
    expect(parseYmd("2026-12-19 ")?.getDate()).toBe(19);
  });

  it("格式不合法返回 null（不抛错）", () => {
    expect(parseYmd("2026/12/19")).toBeNull();
    expect(parseYmd("2026-2-3")).toBeNull();
    expect(parseYmd("abcd")).toBeNull();
    expect(parseYmd("")).toBeNull();
  });

  it("回校：不存在的日期返回 null", () => {
    //2026-02-31会被 Date滚成3月3日 ⇒那不是合法日期
    expect(parseYmd("2026-02-31")).toBeNull();
    expect(parseYmd("2026-02-30")).toBeNull();
    expect(parseYmd("2026-13-01")).toBeNull();
    expect(parseYmd("2026-00-10")).toBeNull();
  });

  it("闰年2-29合法", () => {
    expect(parseYmd("2028-02-29")).not.toBeNull();
  });
});

describe("friendlyDate", () => {
  it("绝对日期 + 星期（不出现「本周/下周」相对表述）", () => {
    expect(friendlyDate("2026-12-19", NOW)).toBe("12月19日 周六");
    expect(friendlyDate("2026-12-22", NOW)).toBe("12月22日 周二");
  });

  it("同一天不会因为「今天」变了而换个说法", () => {
    //同一个日期，在两个不同的「今天」下必须是同一句话
    expect(friendlyDate("2026-12-19", NOW)).toBe(
      friendlyDate("2026-12-19", new Date(2026, 11, 26)),
    );
  });

  it("跨年带年份（12月看1月的日期要看得见是哪一年）", () => {
    expect(friendlyDate("2027-01-02", NOW)).toBe("2027年1月2日 周六");
    expect(friendlyDate("2025-12-30", NOW)).toBe("2025年12月30日 周二");
  });

  it("跨月但同年不帶年份", () => {
    expect(friendlyDate("2027-01-02", new Date(2027, 0, 5))).toBe(
      "1月2日 周六",
    );
  });

  it("算不出来就退回朴素显示", () => {
    expect(friendlyDate("", NOW)).toBe("选择日期");
    expect(friendlyDate("2026-02-31", NOW)).toBe("2026-02-31");
    expect(friendlyDate("not-a-date", NOW)).toBe("not-a-date");
  });
});

describe("phoneErrorText（团长联系方式必填，0013）", () => {
  it("空值算缺失（必填项）", () => {
    expect(phoneErrorText("")).toBe("团长联系方式为必填项");
    expect(phoneErrorText("   ")).toBe("团长联系方式为必填项");
  });

  it("合法手机号通过", () => {
    expect(phoneErrorText("13800138000")).toBeNull();
    expect(phoneErrorText(" 19912345678 ")).toBeNull();
  });

  it("格式不对给出简短的格式提示（与「没填」区分开，2026-12-21 精简文案）", () => {
    expect(phoneErrorText("12345")).toBe("请输入正确的11位手机号");
    expect(phoneErrorText("1380013800")).toBe("请输入正确的11位手机号");
    expect(phoneErrorText("23800138000")).toBe("请输入正确的11位手机号");
  });
});

describe("adoptAiCopywriting（采用 AI 文案，2026-12-22）", () => {
  it("标题已填 ⇒ 标题不动，只回填正文", () => {
    const r = adoptAiCopywriting(
      { title: "我自己的标题", description: "我自己的正文" },
      { title: "AI 生成的标题", description: "AI 生成的正文" },
    );
    expect(r.title).toBe("我自己的标题");
    expect(r.description).toBe("AI 生成的正文");
    expect(r.titleAdopted).toBe(false);
  });

  it("标题为空 ⇒ 可以回填 AI 标题", () => {
    const r = adoptAiCopywriting(
      { title: "", description: "" },
      { title: "AI 生成的标题", description: "AI 生成的正文" },
    );
    expect(r.title).toBe("AI 生成的标题");
    expect(r.description).toBe("AI 生成的正文");
    expect(r.titleAdopted).toBe(true);
  });

  it("标题只有空白字符 ⇒ 视作「没填」，可以回填", () => {
    const r = adoptAiCopywriting(
      { title: "   ", description: "" },
      { title: "AI 生成的标题", description: "AI 生成的正文" },
    );
    expect(r.title).toBe("AI 生成的标题");
    expect(r.titleAdopted).toBe(true);
  });
});

/** `startTimeInFuture` —— 「重新发起」强制重选的提交校验（2026-12-27 改）。 */
describe("startTimeInFuture", () => {
  // ⚠️ 固定「现在」：`2026-12-27 12:00`，否则跑测试那天变了断言就崩。
  const NOW = new Date(2026, 11, 27, 12, 0, 0);

  it("日期/起止时刻都没填 ⇒ 不可提交（必填）", () => {
    expect(startTimeInFuture("", "19:30", "22:00", NOW)).toBe(false);
    expect(startTimeInFuture("2027-01-01", "", "22:00", NOW)).toBe(false);
    expect(startTimeInFuture("2027-01-01", "19:30", "", NOW)).toBe(false);
    expect(startTimeInFuture("", "", "", NOW)).toBe(false);
  });

  it("日期或时刻格式不合法 ⇒ 不可提交", () => {
    expect(startTimeInFuture("2027/1/1", "19:30", "22:00", NOW)).toBe(false);
    expect(startTimeInFuture("2027-01-01", "ab:cd", "22:00", NOW)).toBe(false);
  });

  it("将来的日期 ⇒ 可提交", () => {
    expect(startTimeInFuture("2027-01-01", "09:00", "11:00", NOW)).toBe(true);
  });

  it("开始时刻早在「现在」之前 ⇒ 不可提交（不早于当前）", () => {
    // 2026-12-27 08:00 早于 NOW(12:00) ⇒ 已经开始/过去 ⇒ 拒
    expect(startTimeInFuture("2026-12-27", "08:00", "10:00", NOW)).toBe(false);
  });

  it("同一天但开始时刻还没到 ⇒ 可提交", () => {
    // 2026-12-27 14:00 晚于 NOW(12:00) ⇒ 今天晚些时候 ⇒ 可
    expect(startTimeInFuture("2026-12-27", "14:00", "16:00", NOW)).toBe(true);
  });

  it("恰好等于「现在」的开头时刻 ⇒ 不可提交（不早于当前，含等号）", () => {
    expect(startTimeInFuture("2026-12-27", "12:00", "14:00", NOW)).toBe(false);
  });

  it("结束时刻为空不可提交，但不参与「晚于当前」判定", () => {
    // 结束时刻空 ⇒ 必填不满足 ⇒ 拒
    expect(startTimeInFuture("2027-01-01", "09:00", "", NOW)).toBe(false);
  });
});
