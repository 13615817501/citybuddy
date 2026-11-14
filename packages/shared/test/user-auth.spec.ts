import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ErrorCode } from "../src/contracts/common";
import {
  WechatLoginRequestSchema,
  WechatLoginResponseSchema,
} from "../src/contracts/auth";
import {
  C01_NON_CATEGORY_TAGS,
  C01_PREFERENCE_TAG_MAP,
  PreferenceTag,
  UserSchema,
} from "../src/contracts/user";

/** 从 C01 设计稿里抠出所有偏好标签按钮的文案。 */
function readC01TagLabels(): string[] {
  const html = readFileSync(
    fileURLToPath(
      new URL(
        "../../../docs/design/screens/c-end/01-wechat-auth-preferences.html",
        import.meta.url,
      ),
    ),
    "utf8",
  );
  const labels: string[] = [];
  const buttonRe = /<button class="tag-chip[^"]*"[^>]*>([\s\S]*?)<\/button>/g;
  let matched: RegExpExecArray | null = buttonRe.exec(html);
  while (matched !== null) {
    const text = matched[1]
      .replace(/<[^>]*>/g, "")
      .trim()
      .replace(/\s+/g, " ");
    // 选中态的按钮里带一个「check」图标，先剥掉
    const cleaned = text.replace(/^check\s+/, "");
    if (cleaned) labels.push(cleaned);
    matched = buttonRe.exec(html);
  }
  return labels;
}

describe("UserSchema —— 常住区域", () => {
  it("cityCode / districtCode 可空且默认 null", () => {
    const user = UserSchema.parse({
      id: "3f1a2b4c-5d6e-4f70-8192-a3b4c5d6e7f8",
      nickname: "阿搭",
    });
    expect(user.cityCode).toBeNull();
    expect(user.districtCode).toBeNull();
  });

  it("接受行政区划编码，与中文名并存", () => {
    const user = UserSchema.parse({
      id: "3f1a2b4c-5d6e-4f70-8192-a3b4c5d6e7f8",
      nickname: "阿搭",
      city: "浦东",
      cityCode: "310115",
      districtCode: "310115",
    });
    expect(user.city).toBe("浦东");
    expect(user.cityCode).toBe("310115");
  });
});

describe("WechatLoginRequestSchema", () => {
  const base = { code: "js-code-123" };

  it("只提交 code 也合法（手机号、偏好、区域都可选）", () => {
    expect(WechatLoginRequestSchema.parse(base)).toEqual(base);
  });

  it("拒绝约定集合之外的偏好标签", () => {
    const result = WechatLoginRequestSchema.safeParse({
      ...base,
      preferenceTags: ["极限飞盘"],
    });
    expect(result.success).toBe(false);
  });

  it("接受约定集合之内的偏好标签", () => {
    const result = WechatLoginRequestSchema.safeParse({
      ...base,
      preferenceTags: ["sports", "boardgame"],
    });
    expect(result.success).toBe(true);
  });

  it("拒绝格式不对的手机号", () => {
    expect(
      WechatLoginRequestSchema.safeParse({ ...base, phone: "12345" }).success,
    ).toBe(false);
    expect(
      WechatLoginRequestSchema.safeParse({ ...base, phone: "13800138000" })
        .success,
    ).toBe(true);
  });

  it("区域编码必须是 6 位", () => {
    expect(
      WechatLoginRequestSchema.safeParse({ ...base, homeCityCode: "3101" })
        .success,
    ).toBe(false);
    expect(
      WechatLoginRequestSchema.safeParse({ ...base, homeCityCode: "310000" })
        .success,
    ).toBe(true);
  });
});

describe("WechatLoginResponseSchema", () => {
  it("包含令牌与用户资料", () => {
    const parsed = WechatLoginResponseSchema.parse({
      accessToken: "a",
      refreshToken: "r",
      expiresIn: 900,
      user: {
        id: "3f1a2b4c-5d6e-4f70-8192-a3b4c5d6e7f8",
        nickname: "阿搭",
      },
    });
    expect(parsed.user.preferenceTags).toEqual([]);
    expect(parsed.expiresIn).toBe(900);
  });
});

describe("ErrorCode —— 登录相关的新错误码", () => {
  it("三个新码都在", () => {
    expect(ErrorCode.WECHAT_AUTH_FAILED).toBe("WECHAT_AUTH_FAILED");
    expect(ErrorCode.WECHAT_SERVICE_UNAVAILABLE).toBe(
      "WECHAT_SERVICE_UNAVAILABLE",
    );
    expect(ErrorCode.PHONE_IN_USE).toBe("PHONE_IN_USE");
  });
});

describe("C01 偏好标签映射表", () => {
  it("映射到的值都是合法的 PreferenceTag", () => {
    for (const [label, tags] of Object.entries(C01_PREFERENCE_TAG_MAP)) {
      for (const tag of tags) {
        expect(PreferenceTag).toContain(tag);
      }
      expect(tags.length).toBeGreaterThan(0);
      expect(label.length).toBeGreaterThan(0);
    }
  });

  it("覆盖 C01 设计稿里的全部 13 个标签，没有遗漏", () => {
    const labels = readC01TagLabels();
    expect(labels).toHaveLength(13);

    const mapped = new Set(Object.keys(C01_PREFERENCE_TAG_MAP));
    const nonCategory = new Set<string>(C01_NON_CATEGORY_TAGS);

    for (const label of labels) {
      expect(
        mapped.has(label) || nonCategory.has(label),
        `C01 的标签「${label}」既不在映射表里也不在非类别清单里`,
      ).toBe(true);
    }
  });

  it("映射表与非类别清单互不重叠", () => {
    for (const label of Object.keys(C01_PREFERENCE_TAG_MAP)) {
      expect(C01_NON_CATEGORY_TAGS).not.toContain(label);
    }
  });
});
