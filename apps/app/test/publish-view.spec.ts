import { describe, expect, it } from "vitest";
import {
  publishErrorMessage,
  publishFieldErrorText,
  PUBLISH_ERROR_FALLBACK,
  PUBLISH_ERROR_MESSAGES,
} from "@/utils/activity-view";
import {
  ALLOWED_COVER_TYPES,
  COVER_MAX_BYTES,
  coverContentTypeOf,
} from "@/utils/upload";

describe("发局失败的话术（0008c-1）", () => {
  /**
   * ⚠️ **一个码一句，不统一报「发布失败」** ——
   * 用户要知道**哪一项不对**、**下一步做什么**
   * （同 `ENROLLMENT_ERROR_MESSAGES` 的规矩）。
   */
  it("每个错误码都有对应的话术，不落到兜底", () => {
    for (const code of Object.keys(PUBLISH_ERROR_MESSAGES)) {
      expect(publishErrorMessage(code)).not.toBe(PUBLISH_ERROR_FALLBACK);
    }
  });

  it("未知的码落到兜底话术（不静默、不空白）", () => {
    expect(publishErrorMessage("SOMETHING_NEW")).toBe(PUBLISH_ERROR_FALLBACK);
    expect(publishErrorMessage(undefined)).toBe(PUBLISH_ERROR_FALLBACK);
    expect(publishErrorMessage(null)).toBe(PUBLISH_ERROR_FALLBACK);
  });

  it("开始时间已过与内容违规是**两件事**，话术不同", () => {
    expect(publishErrorMessage("ACTIVITY_ALREADY_STARTED")).not.toBe(
      publishErrorMessage("MODERATION_REJECTED"),
    );
  });
});

describe("发局失败时指明是哪一项（0008c-1）", () => {
  it("把后端给的字段名翻成人话", () => {
    expect(publishFieldErrorText("venueNotes")).toBe("场地设施说明");
    expect(publishFieldErrorText("equipmentNotes")).toBe("装备清单");
    expect(publishFieldErrorText("meetingFeature")).toBe("集合特征");
    expect(publishFieldErrorText("hostContactPhone")).toBe("团长联系方式");
    expect(publishFieldErrorText("title")).toBe("活动主题");
    // ⚠️ 0013：活动区域成了必填项 ⇒ 后端会指明 `field: "district"`，
    // 没有这条映射前端**高亮不到**那个选择器（错误提示会落到别处）。
    expect(publishFieldErrorText("district")).toBe("活动区域");
  });

  it("认不出的字段返回 null（不编一个字段名）", () => {
    expect(publishFieldErrorText("somethingNew")).toBeNull();
    expect(publishFieldErrorText(undefined)).toBeNull();
    expect(publishFieldErrorText(42)).toBeNull();
  });
});

describe("封面图的内容类型判定（0008c-1）", () => {
  it("按扩展名判定类型", () => {
    expect(coverContentTypeOf("/tmp/a.png")).toBe("image/png");
    expect(coverContentTypeOf("/tmp/a.webp")).toBe("image/webp");
    expect(coverContentTypeOf("/tmp/a.jpg")).toBe("image/jpeg");
    expect(coverContentTypeOf("/tmp/a.jpeg")).toBe("image/jpeg");
  });

  it("判定出来的类型都在允许列表里", () => {
    for (const path of ["/tmp/a.png", "/tmp/a.webp", "/tmp/a.jpg", "/tmp/a"]) {
      expect(ALLOWED_COVER_TYPES).toContain(coverContentTypeOf(path));
    }
  });

  it("体积上限是 5 MiB（与后端一致）", () => {
    expect(COVER_MAX_BYTES).toBe(5 * 1024 * 1024);
  });
});
