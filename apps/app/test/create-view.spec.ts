import { describe, expect, it } from "vitest";
import { friendlyDate, parseYmd, startOfWeek } from "@/utils/create-view";

/**
 * `friendlyDate`的展示层单测（2026-12-19随 UI对齐抽出）。
 *
 * ⚠️ **固定 `now`**：这些函数依赖「今天」，测试必须显式传入 now才可复现，
 *否则跑测试那天的日期变了断言就崩。
 *
 * ⚠️这里的日历基础：2026-12-19是**周六**，本周一 =2026-12-14，
 *下周一是2026-12-21。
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
  it("今天 /明天", () => {
    expect(friendlyDate("2026-12-19", NOW)).toBe("今天 12月19日");
    expect(friendlyDate("2026-12-20", NOW)).toBe("明天 12月20日");
  });

  it("本周 X（同一自然周）", () => {
    //本周一12-14、周二12-15（与周六12-19同一周）
    //⚠️显示格式：`本周${星期名去掉周字}` +空格 + M月D日 ⇒ 「本周一」/「本周六」
    expect(friendlyDate("2026-12-14", NOW)).toBe("本周一 12月14日");
    expect(friendlyDate("2026-12-15", NOW)).toBe("本周二 12月15日");
  });

  it("下周 X（跨周但未超两周）", () => {
    //下周一是12-21，下周二12-22
    expect(friendlyDate("2026-12-21", NOW)).toBe("下周一 12月21日");
    expect(friendlyDate("2026-12-22", NOW)).toBe("下周二 12月22日");
  });

  it("跨月/跨年仍取目标日期（不是今天+天数）", () => {
    //下周六12-26 ——月尾
    expect(friendlyDate("2026-12-26", NOW)).toBe("下周六 12月26日");
    //2027-01-02距今天超过两周 ⇒只显示 M月D日（不说第几周）
    expect(friendlyDate("2027-01-02", NOW)).toBe("1月2日");
  });

  it("算不出来就退回朴素显示", () => {
    expect(friendlyDate("", NOW)).toBe("选择日期");
    expect(friendlyDate("2026-02-31", NOW)).toBe("2026-02-31");
    expect(friendlyDate("not-a-date", NOW)).toBe("not-a-date");
  });
});

describe("startOfWeek", () => {
  it("本周一是12-14（2026-12-19所在周）", () => {
    const monday = startOfWeek(NOW);
    expect(monday.getFullYear()).toBe(2026);
    expect(monday.getMonth()).toBe(11);
    expect(monday.getDate()).toBe(14);
  });
});
