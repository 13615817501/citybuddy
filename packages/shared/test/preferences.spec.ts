import { describe, expect, it } from "vitest";
import { ErrorCode } from "../src/contracts/common";
import {
  AdministrativeDivisionListSchema,
  AdministrativeDivisionSchema,
} from "../src/contracts/geo";
import { UpdatePreferencesRequestSchema } from "../src/contracts/user";

describe("UpdatePreferencesRequestSchema —— 更新偏好与常住区域", () => {
  it("三个字段都可选（空请求体合法）", () => {
    expect(UpdatePreferencesRequestSchema.parse({})).toEqual({});
  });

  it("接受约定集合之内的偏好标签", () => {
    const parsed = UpdatePreferencesRequestSchema.parse({
      preferenceTags: ["sports", "food"],
      homeCityCode: "310000",
      homeDistrictCode: "310115",
    });
    expect(parsed.preferenceTags).toEqual(["sports", "food"]);
    expect(parsed.homeDistrictCode).toBe("310115");
  });

  it("拒绝约定集合之外的偏好标签", () => {
    const result = UpdatePreferencesRequestSchema.safeParse({
      preferenceTags: ["极限飞盘"],
    });
    expect(result.success).toBe(false);
  });

  it("空数组合法 —— 表示「清空偏好」而不是「不提交」", () => {
    const parsed = UpdatePreferencesRequestSchema.parse({ preferenceTags: [] });
    expect(parsed.preferenceTags).toEqual([]);
  });

  it("区域编码必须是 6 位", () => {
    expect(
      UpdatePreferencesRequestSchema.safeParse({ homeDistrictCode: "3101" })
        .success,
    ).toBe(false);
    expect(
      UpdatePreferencesRequestSchema.safeParse({ homeDistrictCode: "310115" })
        .success,
    ).toBe(true);
  });
});

describe("AdministrativeDivisionSchema —— 行政区划", () => {
  it("城市项的 cityCode 为 null，区域项有", () => {
    const city = AdministrativeDivisionSchema.parse({
      code: "310000",
      name: "上海",
      fullName: "上海市",
      cityCode: null,
    });
    expect(city.cityCode).toBeNull();

    const district = AdministrativeDivisionSchema.parse({
      code: "310115",
      name: "浦东",
      fullName: "浦东新区",
      cityCode: "310000",
    });
    expect(district.cityCode).toBe("310000");
  });

  it("编码必须是 6 位数字", () => {
    expect(
      AdministrativeDivisionSchema.safeParse({
        code: "3101",
        name: "浦东",
        fullName: "浦东新区",
      }).success,
    ).toBe(false);
  });

  it("列表 schema 接受扁平数组", () => {
    const parsed = AdministrativeDivisionListSchema.parse([
      { code: "310000", name: "上海", fullName: "上海市", cityCode: null },
      {
        code: "310115",
        name: "浦东",
        fullName: "浦东新区",
        cityCode: "310000",
      },
    ]);
    expect(parsed).toHaveLength(2);
  });
});

describe("ErrorCode —— 偏好相关的新错误码", () => {
  it("PREFERENCE_TAG_INVALID 在", () => {
    expect(ErrorCode.PREFERENCE_TAG_INVALID).toBe("PREFERENCE_TAG_INVALID");
  });
});
