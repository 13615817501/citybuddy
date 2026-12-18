import { describe, expect, it } from "vitest";
import {
  banExpiryQuick,
  banExpiryToIso,
  formatBanExpiry,
  localDateTime,
  validateBanExpiry,
} from "./ban-expiry";

/**
 * 封禁到期时间的纯函数（0011 合并前验收修复）。
 *
 * 重点守三件：
 *   1. **永久封禁没有到期时间，也就没有错**；
 *   2. **过去的时间被拦住**（不能封一个已经到点的期限）；
 *   3. **本地时间 ⇄ ISO 的往返不偏 8 小时**（时区口径）。
 */

const NOW = new Date("2026-12-19T10:00:00.000Z");

describe("validateBanExpiry", () => {
  it("**永久封禁没有错**（默认态）", () => {
    expect(
      validateBanExpiry({ permanent: true, date: "", time: "" }, NOW),
    ).toBeUndefined();
  });

  it("临时封禁**没选日期** → 拦", () => {
    expect(
      validateBanExpiry({ permanent: false, date: "", time: "10:00" }, NOW),
    ).toBe("请选择封禁到期日期");
  });

  it("临时封禁**没选时间** → 拦", () => {
    expect(
      validateBanExpiry(
        { permanent: false, date: "2026-12-20", time: "" },
        NOW,
      ),
    ).toBe("请选择封禁到期时间");
  });

  it("**过去的时间** → 拦", () => {
    expect(
      validateBanExpiry(
        { permanent: false, date: "2026-12-01", time: "10:00" },
        NOW,
      ),
    ).toBe("封禁到期时间必须晚于当前时间");
  });

  it("**等于当前时刻**也算过去（必须严格晚于）", () => {
    expect(
      validateBanExpiry(
        { permanent: false, date: "2026-12-19", time: "18:00" },
        NOW,
      ),
    ).toBe("封禁到期时间必须晚于当前时间");
  });

  it("**将来的时间** → 通过", () => {
    expect(
      validateBanExpiry(
        { permanent: false, date: "2026-12-20", time: "10:00" },
        NOW,
      ),
    ).toBeUndefined();
  });

  it("格式不对（乱写的日期 / 越界的时间）→ 拦", () => {
    expect(
      validateBanExpiry(
        { permanent: false, date: "2026/12/20", time: "25:00" },
        NOW,
      ),
    ).toBe("到期时间格式不正确");
  });
});

describe("banExpiryToIso", () => {
  it("**永久封禁返回 null** —— 调用方据此不传 `until`", () => {
    expect(banExpiryToIso({ permanent: true, date: "", time: "" })).toBeNull();
  });

  it("本地时间 → ISO（UTC）—— **不偏 8 小时**", () => {
    const iso = banExpiryToIso({
      permanent: false,
      date: "2026-12-31",
      time: "23:59",
    });
    // 本地 2026-12-31 23:59 → 东八区 = UTC 2026-12-31 15:59
    expect(iso).toBe("2026-12-31T15:59:00.000Z");
  });
});

describe("formatBanExpiry", () => {
  it("ISO → 本地展示（`2026-12-31 23:59`）", () => {
    expect(formatBanExpiry("2026-12-31T15:59:00.000Z")).toBe(
      "2026-12-31 23:59",
    );
  });

  it("往返一致：填什么就显示什么", () => {
    const iso = banExpiryToIso({
      permanent: false,
      date: "2026-12-31",
      time: "23:59",
    });
    expect(formatBanExpiry(iso as string)).toBe("2026-12-31 23:59");
  });
});

describe("banExpiryQuick", () => {
  it("1 天 / 7 天 / 30 天 → 都是**将来**的本地时间", () => {
    for (const days of [1, 7, 30]) {
      const quick = banExpiryQuick(days, NOW);
      const parsed = localDateTime(quick.date, quick.time);
      expect(parsed).not.toBeNull();
      expect((parsed as Date).getTime()).toBeGreaterThan(NOW.getTime());
    }
  });

  it("30 天 ≈ 一个月后（差值在 30 天 ± 2 分钟内）", () => {
    const quick = banExpiryQuick(30, NOW);
    const parsed = localDateTime(quick.date, quick.time) as Date;
    const diff = parsed.getTime() - NOW.getTime();
    const day = 24 * 60 * 60 * 1000;
    expect(diff).toBeGreaterThan(30 * day);
    expect(diff).toBeLessThan(30 * day + 2 * 60 * 1000);
  });
});
