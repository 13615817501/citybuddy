import { describe, expect, it } from "vitest";
import {
  AdminCreateActivitySchema,
  CreateActivitySchema,
  MinActivityCapacity,
  OfficialActivityStatsSchema,
  OfficialHostListSchema,
  OfficialHostSchema,
} from "../src/contracts/activity";

const OFFICIAL_HOST_ID = "11111111-1111-4111-8111-111111111111";

/** 一份最小合法的发布请求（其余字段走默认值）。 */
const baseCreate = {
  hostId: OFFICIAL_HOST_ID,
  title: "【官方种子局】周六滨江日落羽毛球",
  category: "sports" as const,
  city: "上海",
  // ⚠️ **活动区域与团长联系方式是发局必填**（0013）——
  // 官方发局与 C 端发局共用同一份契约（`AdminCreateActivitySchema = CreateActivitySchema.extend`），
  // 所以这里也要给，否则下面的断言测的是「缺字段」而不是「字段语义」。
  district: "浦东",
  hostContactPhone: "13800138000",
  scheduledAt: "2030-05-17T16:30:00+08:00",
  capacity: 6,
};

describe("OfficialHostSchema", () => {
  it("接受官方身份的五项展示字段", () => {
    const parsed = OfficialHostSchema.parse({
      id: OFFICIAL_HOST_ID,
      nickname: "CityBuddy 官方搭子俱乐部",
      avatarUrl: null,
      creditScore: 95,
      publishedOfficialCount: 12,
    });
    expect(parsed.nickname).toBe("CityBuddy 官方搭子俱乐部");
    expect(parsed.creditScore).toBe(95);
    expect(parsed.publishedOfficialCount).toBe(12);
  });

  it("avatarUrl 缺省时回落成 null（前端退回首字徽章）", () => {
    const parsed = OfficialHostSchema.parse({
      id: OFFICIAL_HOST_ID,
      nickname: "官方周末运动分会",
      creditScore: 95,
      publishedOfficialCount: 0,
    });
    expect(parsed.avatarUrl).toBeNull();
  });

  it("拒绝信用分超过 100", () => {
    expect(() =>
      OfficialHostSchema.parse({
        id: OFFICIAL_HOST_ID,
        nickname: "官方探店体验社",
        creditScore: 200,
        publishedOfficialCount: 0,
      }),
    ).toThrow();
  });

  it("拒绝非 uuid 的身份 id", () => {
    expect(() =>
      OfficialHostSchema.parse({
        id: "not-a-uuid",
        nickname: "官方探店体验社",
        creditScore: 95,
        publishedOfficialCount: 0,
      }),
    ).toThrow();
  });

  it("拒绝负的已发布局数（计数不可能是负数）", () => {
    expect(() =>
      OfficialHostSchema.parse({
        id: OFFICIAL_HOST_ID,
        nickname: "官方探店体验社",
        creditScore: 95,
        publishedOfficialCount: -1,
      }),
    ).toThrow();
  });

  it("列表可以为空 —— 那是「没有可用官方身份」的真实状态，不是错误", () => {
    expect(OfficialHostListSchema.parse({ items: [] }).items).toEqual([]);
  });
});

describe("OfficialActivityStatsSchema", () => {
  it("接受四项统计", () => {
    const parsed = OfficialActivityStatsSchema.parse({
      ongoingOfficial: 12,
      todayNewOfficial: 3,
      draftOfficial: 2,
      fullOfficial: 4,
    });
    expect(parsed.ongoingOfficial).toBe(12);
    expect(parsed.todayNewOfficial).toBe(3);
    expect(parsed.draftOfficial).toBe(2);
    expect(parsed.fullOfficial).toBe(4);
  });

  it("当日无数据时是 0，不是 null", () => {
    const parsed = OfficialActivityStatsSchema.parse({
      ongoingOfficial: 0,
      todayNewOfficial: 0,
      draftOfficial: 0,
      fullOfficial: 0,
    });
    expect(parsed.todayNewOfficial).toBe(0);
  });

  it("拒绝负数", () => {
    expect(() =>
      OfficialActivityStatsSchema.parse({
        ongoingOfficial: -1,
        todayNewOfficial: 0,
        draftOfficial: 0,
        fullOfficial: 0,
      }),
    ).toThrow();
  });

  it("拒绝小数", () => {
    expect(() =>
      OfficialActivityStatsSchema.parse({
        ongoingOfficial: 4.2,
        todayNewOfficial: 0,
        draftOfficial: 0,
        fullOfficial: 0,
      }),
    ).toThrow();
  });

  /**
   * ⚠️ 这条断言的是「**契约里没有**设计稿画的那几项算不出来的数」。
   *
   * 满员耗时 / 带动新用户 / 健康度 88% 库里都算不出来（没有满员时刻、
   * 没有归因链路、没有目标值）。契约里不存在这些字段，前端就没有
   * 「必须编一个数字填上去」的压力 —— 这是红线的正向用法。
   *
   * 0007c 验收追加的 `draftOfficial` / `fullOfficial` **是算得出来的**
   * （草稿计数 / 进行中里已满员的计数），B04 用它俩把稿上的第三格与
   * 环形图换成真数字，所以它们进契约、进这条白名单。
   */
  it("契约里只存在算得出来的统计项", () => {
    const shape = OfficialActivityStatsSchema.shape;
    expect(Object.keys(shape).sort()).toEqual([
      "draftOfficial",
      "fullOfficial",
      "ongoingOfficial",
      "todayNewOfficial",
    ]);
  });
});

describe("AdminCreateActivitySchema", () => {
  it("接受完整请求，status 缺省时是直接上线", () => {
    const parsed = AdminCreateActivitySchema.parse(baseCreate);
    expect(parsed.hostId).toBe(OFFICIAL_HOST_ID);
    expect(parsed.status).toBe("open");
  });

  it("接受存草稿", () => {
    expect(
      AdminCreateActivitySchema.parse({ ...baseCreate, status: "draft" })
        .status,
    ).toBe("draft");
  });

  it("拒绝 draft / open 以外的状态（运营不能直接发一条已取消或已下架的活动）", () => {
    expect(() =>
      AdminCreateActivitySchema.parse({ ...baseCreate, status: "cancelled" }),
    ).toThrow();
    expect(() =>
      AdminCreateActivitySchema.parse({ ...baseCreate, status: "offline" }),
    ).toThrow();
  });

  it("缺 hostId 时拒绝（发布身份是必填）", () => {
    const { hostId: _hostId, ...withoutHost } = baseCreate;
    expect(() => AdminCreateActivitySchema.parse(withoutHost)).toThrow();
  });

  it("拒绝非 uuid 的 hostId", () => {
    expect(() =>
      AdminCreateActivitySchema.parse({ ...baseCreate, hostId: "阿强" }),
    ).toThrow();
  });

  /**
   * ⚠️ **官方标记不由调用方决定** —— 契约里刻意没有 `isOfficial`，
   * 它由服务端强制写入。Zod 默认剥掉未知键，所以传了也不会出现在结果里。
   */
  it("不接受调用方指定 isOfficial（剥掉，由服务端强制）", () => {
    const parsed = AdminCreateActivitySchema.parse({
      ...baseCreate,
      isOfficial: false,
    });
    expect("isOfficial" in parsed).toBe(false);
  });

  it("契约形状里没有 isOfficial 这一项", () => {
    expect(Object.keys(AdminCreateActivitySchema.shape)).not.toContain(
      "isOfficial",
    );
  });

  // ---- 下面这组断言的是「extend 之后，C 端发局的校验规则一条都没丢」

  it("继承 C 端发局的全部字段", () => {
    const inherited = Object.keys(CreateActivitySchema.shape);
    const extended = Object.keys(AdminCreateActivitySchema.shape);
    for (const key of inherited) {
      expect(extended).toContain(key);
    }
    // 只多两个：hostId 与 status
    expect(extended.length).toBe(inherited.length + 2);
  });

  it("title 仍是 1–60（超长拒绝）", () => {
    expect(() =>
      AdminCreateActivitySchema.parse({
        ...baseCreate,
        title: "长".repeat(61),
      }),
    ).toThrow();
  });

  it("title 空白串在前端就该被拦住（min(1) 只挡空串，trim 判空在后端 service）", () => {
    expect(() =>
      AdminCreateActivitySchema.parse({ ...baseCreate, title: "" }),
    ).toThrow();
  });

  it("capacity 下限 = 平台成局门槛：2 人被拒、3 人放行（B/C 端同源）", () => {
    // 门槛值是**产品口径**不是随手挑的默认数：改它等于改「成局」的定义，
    // 所以这里写死断言 3，改动必须是有意识的（看板「成局率 (≥3人)」同口径）
    expect(MinActivityCapacity).toBe(3);

    // B 端（AdminCreateActivitySchema 继承 CreateActivitySchema）
    expect(() =>
      AdminCreateActivitySchema.parse({ ...baseCreate, capacity: 2 }),
    ).toThrow();
    // C 端发局走的是同一个 schema —— 不能只收紧 B 端留个后门
    expect(() =>
      CreateActivitySchema.parse({ ...baseCreate, capacity: 2 }),
    ).toThrow();

    expect(
      AdminCreateActivitySchema.parse({ ...baseCreate, capacity: 3 }).capacity,
    ).toBe(3);
    expect(
      CreateActivitySchema.parse({ ...baseCreate, capacity: 3 }).capacity,
    ).toBe(3);
  });

  it("hostContactPhone 是发局必填，且必须是合法手机号（0013）", () => {
    // ⚠️ **官方发局不豁免必填** —— 它与 C 端发局共用同一份契约
    expect(() => {
      const { hostContactPhone, ...withoutPhone } = baseCreate;
      void hostContactPhone;
      AdminCreateActivitySchema.parse(withoutPhone);
    }).toThrow();
    expect(() =>
      AdminCreateActivitySchema.parse({
        ...baseCreate,
        hostContactPhone: "12345",
      }),
    ).toThrow();
    expect(
      AdminCreateActivitySchema.parse({
        ...baseCreate,
        hostContactPhone: "13800138000",
      }).hostContactPhone,
    ).toBe("13800138000");
  });

  it("活动区域是发局必填（0013）", () => {
    expect(() => {
      const { district, ...withoutDistrict } = baseCreate;
      void district;
      AdminCreateActivitySchema.parse(withoutDistrict);
    }).toThrow();
    expect(AdminCreateActivitySchema.parse(baseCreate).district).toBe("浦东");
  });

  it("三个自由文本字段仍是可空 + 200 字上限", () => {
    const parsed = AdminCreateActivitySchema.parse(baseCreate);
    expect(parsed.venueNotes).toBeNull();
    expect(parsed.equipmentNotes).toBeNull();
    expect(parsed.meetingFeature).toBeNull();
    expect(() =>
      AdminCreateActivitySchema.parse({
        ...baseCreate,
        meetingFeature: "长".repeat(201),
      }),
    ).toThrow();
  });

  it("feeMode / feeCents 的默认值不变", () => {
    const parsed = AdminCreateActivitySchema.parse(baseCreate);
    expect(parsed.feeMode).toBe("free");
    expect(parsed.feeCents).toBeNull();
  });

  it("coverKey 仍可空（无封面图也能发布）", () => {
    expect(AdminCreateActivitySchema.parse(baseCreate).coverKey).toBeNull();
  });
});
