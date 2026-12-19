import { UnprocessableEntityException } from "@nestjs/common";
import { GeoController } from "../src/modules/geo/geo.controller";
import { UserService } from "../src/modules/user/user.service";
import type { PrismaService } from "../src/prisma/prisma.service";

/**
 * 「选常住区」与「改偏好」的落地（0008a-1）。
 *
 * 覆盖的**不变量**：
 *   · 区划字典只有一份（后端），且接口吐出的是这份字典本身；
 *   · 偏好与常住区域**没提交的保持原值**（不提交 ≠ 清空）；
 *   · 非法取值**拒绝**而不是静默丢弃（用户明确勾选的东西被丢掉会让人以为选上了）；
 *   · 常住城市的中文名跟着编码一起改（只改编码会出现「编码是浦东、名字是上海」）。
 */

const USER_ID = "3f1a2b4c-5d6e-4f70-8192-a3b4c5d6e7f8";

interface ServiceHarness {
  service: UserService;
  update: jest.Mock;
}

function makeService(
  options: { user?: Record<string, unknown> } = {},
): ServiceHarness {
  const update = jest
    .fn()
    .mockImplementation(
      async (args: {
        where: { id: string };
        data: Record<string, unknown>;
      }) => ({
        id: args.where.id,
        nickname: "阿搭",
        avatarUrl: null,
        preferenceTags: (args.data.preferenceTags ?? ["sports"]) as string[],
        preferenceSubTags: (args.data.preferenceSubTags ?? []) as string[],
        city: (args.data.city ?? "上海") as string | null,
        homeCityCode: (args.data.homeCityCode ?? "310000") as string | null,
        homeDistrictCode: (args.data.homeDistrictCode ?? "310115") as
          string | null,
        ...options.user,
      }),
    );

  const prisma = {
    user: { update },
  } as unknown as PrismaService;

  const service = new UserService(
    prisma,
    {} as never,
    {} as never,
    {} as never,
  );
  return { service, update };
}

describe("GeoController —— 行政区划列表", () => {
  const controller = new GeoController();
  /** 不传参数 = 取全部（与加 cityCode 参数之前逐字节相同）。 */
  const all = () => controller.districts({});

  it("吐出城市与其全部区域，扁平且城市在前", () => {
    const list = all();
    expect(list[0].code).toBe("310000");
    // 上海 + 16 个区
    expect(list.filter((d) => d.cityCode === "310000")).toHaveLength(16);
    // 杭州 + 13 个区（0012）
    expect(list.filter((d) => d.cityCode === "330100")).toHaveLength(13);
    // 城市本身没有上级 —— 不计入任何城市的辖区数
    expect(list.filter((d) => d.cityCode === null)).toHaveLength(2);
  });

  it("区域项带 cityCode，城市项的 cityCode 为 null", () => {
    const list = all();
    const pudong = list.find((d) => d.code === "310115");
    expect(pudong?.name).toBe("浦东");
    expect(pudong?.cityCode).toBe("310000");
    // ⚠️ 城市项**也有**这个键（值为 null）—— 字段忽有忽无的话，
    // 前端得判「有没有这个键」，防漂移测试也断言不了字段集合。
    expect(list.find((d) => d.code === "310000")?.cityCode).toBeNull();
  });

  it("「临港」归浦东（310115）—— 别名不出现在接口里，但字典本身是对的", () => {
    const list = all();
    expect(list.find((d) => d.code === "310115")?.fullName).toBe("浦东新区");
  });

  it("按城市取 → 只给该城市及其区域（0012）", () => {
    const list = controller.districts({ cityCode: "330100" });
    expect(list[0].code).toBe("330100");
    expect(list).toHaveLength(14); // 杭州 + 13 个区
    expect(
      list.every((d) => d.cityCode === "330100" || d.code === "330100"),
    ).toBe(true);
  });

  it("按平台不支持的城市取 → 空列表，不报错（0012）", () => {
    expect(controller.districts({ cityCode: "999999" })).toEqual([]);
  });

  it("不传 cityCode → 返回全部，与逐个城市取再合并一致（0012）", () => {
    const allList = all();
    const merged = [
      ...controller.districts({ cityCode: "310000" }),
      ...controller.districts({ cityCode: "330100" }),
    ];
    expect(merged.map((d) => d.code)).toEqual(allList.map((d) => d.code));
  });
});

describe("UserService.updatePreferences —— 更新偏好与常住区域", () => {
  it("提交偏好与区域 → 写入，且城市中文名跟着编码一起改", async () => {
    const { service, update } = makeService();

    const result = await service.updatePreferences(USER_ID, {
      preferenceTags: ["sports", "food"],
      homeCityCode: "310000",
      homeDistrictCode: "310115",
    });

    const data = update.mock.calls[0][0].data;
    expect(data.preferenceTags).toEqual(["sports", "food"]);
    expect(data.homeDistrictCode).toBe("310115");
    expect(data.homeCityCode).toBe("310000");
    // ⚠️ 城市中文名必须跟着改，否则「编码是浦东、名字是上海」
    expect(data.city).toBe("上海");
    expect(result.district).toBe("浦东");
    expect(result.districtCode).toBe("310115");
  });

  it("只提交区域 → 城市从区域推导出来", async () => {
    const { service, update } = makeService();

    await service.updatePreferences(USER_ID, { homeDistrictCode: "310104" });

    const data = update.mock.calls[0][0].data;
    expect(data.homeDistrictCode).toBe("310104");
    expect(data.homeCityCode).toBe("310000");
    expect(data.city).toBe("上海");
  });

  it("没提交的字段**不写**（保持原值，不是清空）", async () => {
    const { service, update } = makeService();

    await service.updatePreferences(USER_ID, { preferenceTags: ["study"] });

    const data = update.mock.calls[0][0].data;
    expect(data.preferenceTags).toEqual(["study"]);
    expect(data.homeCityCode).toBeUndefined();
    expect(data.homeDistrictCode).toBeUndefined();
    expect(data.city).toBeUndefined();
  });

  it("提交空数组 → 清空偏好（不是「不提交」）", async () => {
    const { service, update } = makeService();

    await service.updatePreferences(USER_ID, { preferenceTags: [] });

    expect(update.mock.calls[0][0].data.preferenceTags).toEqual([]);
  });

  it("偏好标签非法 → 422 PREFERENCE_TAG_INVALID（拒绝，不静默丢弃）", async () => {
    const { service, update } = makeService();

    await expect(
      service.updatePreferences(USER_ID, {
        preferenceTags: ["极限飞盘" as never],
      }),
    ).rejects.toThrow(UnprocessableEntityException);

    try {
      await service.updatePreferences(USER_ID, {
        preferenceTags: ["极限飞盘" as never],
      });
    } catch (error) {
      expect(
        (error as { getResponse: () => { code: string } }).getResponse().code,
      ).toBe("PREFERENCE_TAG_INVALID");
    }
    expect(update).not.toHaveBeenCalled();
  });

  it("常住区域编码无法识别 → 422 VALIDATION_ERROR", async () => {
    const { service, update } = makeService();

    await expect(
      service.updatePreferences(USER_ID, { homeDistrictCode: "999999" }),
    ).rejects.toThrow(UnprocessableEntityException);
    expect(update).not.toHaveBeenCalled();
  });

  it("区域不属于所选城市 → 422", async () => {
    const { service } = makeService();

    await expect(
      service.updatePreferences(USER_ID, {
        homeCityCode: "310000",
        homeDistrictCode: "110101",
      }),
    ).rejects.toThrow(UnprocessableEntityException);
  });

  it("只改本人 —— userId 从入参取，请求体里没有别人的 id", async () => {
    const { service, update } = makeService();

    await service.updatePreferences(USER_ID, { preferenceTags: ["music"] });

    expect(update.mock.calls[0][0].where).toEqual({ id: USER_ID });
  });

  it("提交**细分标签** → 存细分标签，类目由它推导", async () => {
    const { service, update } = makeService();

    const result = await service.updatePreferences(USER_ID, {
      // 同次提交的类目是错的 —— 服务端以细分标签为准
      preferenceTags: ["music"],
      preferenceSubTags: ["羽毛球搭子", "剧本杀/重策桌游"],
    });

    const data = update.mock.calls[0][0].data;
    expect(data.preferenceSubTags).toEqual(["羽毛球搭子", "剧本杀/重策桌游"]);
    expect(data.preferenceTags).toEqual(["sports", "boardgame"]);
    expect(result.preferenceSubTags).toEqual(["羽毛球搭子", "剧本杀/重策桌游"]);
  });

  it("只提交类目 → 细分标签被清空（两者不许不一致）", async () => {
    const { service, update } = makeService();

    await service.updatePreferences(USER_ID, { preferenceTags: ["sports"] });

    expect(update.mock.calls[0][0].data.preferenceSubTags).toEqual([]);
  });

  it("非法细分标签 → 422 PREFERENCE_SUB_TAG_INVALID", async () => {
    const { service, update } = makeService();

    try {
      await service.updatePreferences(USER_ID, {
        preferenceSubTags: ["不存在的标签"],
      });
      throw new Error("应该抛异常");
    } catch (error) {
      expect(
        (error as { getResponse: () => { code: string } }).getResponse().code,
      ).toBe("PREFERENCE_SUB_TAG_INVALID");
    }
    expect(update).not.toHaveBeenCalled();
  });

  it("非类别的细分标签不产出类目（不污染画像语义）", async () => {
    const { service, update } = makeService();

    await service.updatePreferences(USER_ID, {
      preferenceSubTags: ["新手包容/友好"],
    });

    const data = update.mock.calls[0][0].data;
    expect(data.preferenceTags).toEqual([]);
    expect(data.preferenceSubTags).toEqual(["新手包容/友好"]);
  });
});
