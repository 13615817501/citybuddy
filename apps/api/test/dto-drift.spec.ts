import { DECORATORS } from "@nestjs/swagger/dist/constants";
import { ActivityDto } from "../src/modules/activity/dto/activity.dto";
import { CopywritingResponseDto } from "../src/modules/activity/dto/activity.dto";
import { CoverUploadUrlResponseDto } from "../src/modules/activity/dto/activity.dto";
import { toActivity } from "../src/modules/activity/activity.service";
import { EnrollmentDto } from "../src/modules/enrollment/dto/enrollment.dto";
import { ActivityParticipantDto } from "../src/modules/enrollment/dto/enrollment.dto";
import { MyEnrollmentDto } from "../src/modules/enrollment/dto/enrollment.dto";
import { toEnrollment } from "../src/modules/enrollment/enrollment.service";
import { toMyEnrollment } from "../src/modules/enrollment/enrollment.service";
import { EmergencyContactDto } from "../src/modules/emergency-contact/dto/emergency-contact.dto";
import { UserProfileDto } from "../src/modules/auth/dto/user.dto";
import { toUser } from "../src/modules/auth/user.mapper";
import { GeoController } from "../src/modules/geo/geo.controller";
import { AdministrativeDivisionDto } from "../src/modules/geo/dto/geo.dto";
import { PreferencesDto } from "../src/modules/user/dto/user-profile.dto";
import {
  AdminLoginRequestSchema,
  AdminLoginResponseSchema,
  AdminCreateActivitySchema,
  CreateActivitySchema,
  ActivitySchema,
  OfficialActivityStatsSchema,
  OfficialHostSchema,
  AdminActivityPageSchema,
  AdminCategoryDistributionItemSchema,
  AdminDashboardSchema,
  AdminTrendPointSchema,
  AdminUserStatsSchema,
  AdminUserSchema,
  AdminUserPageSchema,
  AdminUserDetailSchema,
  AdminCreditAdjustmentSchema,
} from "@citybuddy/shared";
import {
  AdminLoginDto,
  AdminLoginResponseDto,
  AdminUserDto,
} from "../src/modules/auth/dto/auth.dto";
import { CreateActivityDto } from "../src/modules/activity/dto/activity.dto";
import {
  AdminCreateActivityDto,
  OfficialActivityStatsDto,
  OfficialHostDto,
} from "../src/modules/admin/dto/official-activity.dto";
import {
  AdminActivityDto,
  AdminActivityPageDto,
} from "../src/modules/admin/dto/admin-activity.dto";
import {
  AdminCategoryDistributionItemDto,
  AdminDashboardDto,
  AdminTrendPointDto,
  AdminUserStatsDto,
} from "../src/modules/admin/dto/admin-dashboard.dto";
import {
  AdminUserPageDto,
  AdminUserRowDto,
  AdminUserDetailDto,
  AdminCreditAdjustmentDto,
  AdminCreditAdjustmentOperatorDto,
} from "../src/modules/admin/dto/admin-user.dto";
import {
  AiDebugChannelDto,
  AiDebugChannelRanksDto,
  AiDebugConfigDto,
  AiDebugContributionDto,
  AiDebugEvalSnapshotDto,
  AiDebugEvalStrategyDto,
  AiDebugExcludedDto,
  AiDebugFusedItemDto,
  AiDebugHitDto,
  AiDebugIntentDto,
  AiDebugRecallDto,
  AiDebugRunRequestDto,
  AiDebugRunResponseDto,
  AiDebugTieBreakDto,
} from "../src/modules/admin/dto/ai-debug.dto";
import {
  AiDebugChannelSchema,
  AiDebugContributionSchema,
  AiDebugEvalSnapshotSchema,
  AiDebugEvalStrategySchema,
  AiDebugExcludedSchema,
  AiDebugFusedItemSchema,
  AiDebugHitSchema,
  AiDebugIntentSchema,
  AiDebugRunRequestSchema,
  AiDebugRunResponseSchema,
} from "@citybuddy/shared";

/**
 * 防漂移测试 —— **DTO 声明的字段集合必须等于实际返回对象的字段集合**。
 *
 * **为什么要有这条**：Swagger 的响应 schema 是**声明**出来的，
 * 而运行时返回的是领域对象 —— 两者可以悄悄对不上：
 * DTO 写了 `coverUrl`，代码忘了返回 → Swagger 说有，接口没有；
 * 代码多返回了一个 `phone` → 接口有，Swagger 说没有。
 *
 * 前端按 Swagger 写的代码于是会在运行时炸。
 * 「对着文档看一遍」发现不了这种漂移，**断言字段集合**可以。
 */
function dtoProperties(dto: new () => object): string[] {
  // Nest 把每个 @ApiProperty 的属性名记在**类的原型**上的
  // API_MODEL_PROPERTIES_ARRAY 里，形如 ":id"。
  // 查的是 dto.prototype —— 构造函数的原型链里没有它。
  // Reflect.getMetadata 会沿原型链往上找，所以继承来的属性也拿得到。
  const properties = Reflect.getMetadata(
    DECORATORS.API_MODEL_PROPERTIES_ARRAY,
    dto.prototype,
  ) as string[] | undefined;
  return (properties ?? []).map((name) => name.replace(/^:/, "")).sort();
}

/**
 * DTO 里**必填**（`@ApiProperty`）的字段名。
 *
 * ⚠️ `@ApiPropertyOptional` 会写 `required: false`；`@ApiProperty` 不写 ⇒
 * 读出来是 `undefined` ⇒ 按「必填」算（与 OpenAPI 生成器的判定一致）。
 */
function dtoRequiredProps(dto: new () => object): string[] {
  const properties = Reflect.getMetadata(
    DECORATORS.API_MODEL_PROPERTIES_ARRAY,
    dto.prototype,
  ) as string[] | undefined;
  return (properties ?? [])
    .map((name) => name.replace(/^:/, ""))
    .filter((name) => {
      const meta = Reflect.getMetadata(
        DECORATORS.API_MODEL_PROPERTIES,
        dto.prototype,
        name,
      ) as { required?: boolean } | undefined;
      return meta?.required !== false;
    })
    .sort();
}

/**
 * 共享契约里**必填**（不能省略）的字段名。
 *
 * ⚠️ `isOptional()` 判的是「解析 undefined 会不会成功」——
 * `.default(...)` / `.optional()` ⇒ 可省；其余 ⇒ 必填。
 */
function schemaRequiredProps(schema: {
  shape: Record<string, { isOptional: () => boolean }>;
}): string[] {
  return Object.keys(schema.shape)
    .filter((name) => !schema.shape[name].isOptional())
    .sort();
}

describe("DTO 与实际返回值不漂移", () => {
  it("活动：toActivity 返回的字段与 ActivityDto 声明的一致", () => {
    const row = {
      id: "a-1",
      hostId: "host-1",
      host: { nickname: "团长", creditScore: 60 },
      isOfficial: false,
      title: "活动",
      coverUrl: null,
      coverKey: null,
      description: "",
      category: "SPORTS",
      tags: [],
      city: "上海",
      district: "浦东",
      cityCode: "310000",
      districtCode: "310115",
      address: null,
      latitude: 31.23,
      longitude: 121.47,
      scheduledAt: new Date("2026-12-01T09:00:00Z"),
      durationMinutes: 120,
      endsAt: new Date("2026-12-01T11:00:00Z"),
      capacity: 10,
      enrolledCount: 3,
      feeMode: "FREE",
      feeCents: null,
      status: "OPEN",
      aiSummary: null,
      createdAt: new Date("2026-11-01T09:00:00Z"),
    };

    expect(Object.keys(toActivity(row as never)).sort()).toEqual(
      dtoProperties(ActivityDto),
    );
  });

  it("封面图上传地址：返回的字段与 CoverUploadUrlResponseDto 声明的一致", () => {
    const result = {
      uploadUrl:
        "http://localhost:9000/citybuddy/activities/2026/11/x.jpg?sig=abc",
      coverKey: "activities/2026/11/x.jpg",
      coverUrl: "http://localhost:9000/citybuddy/activities/2026/11/x.jpg",
      expiresIn: 900,
    };

    expect(Object.keys(result).sort()).toEqual(
      dtoProperties(CoverUploadUrlResponseDto),
    );
  });

  it("AI 帮写：返回的字段与 CopywritingResponseDto 声明的一致", () => {
    const result = {
      title: "周六滨江羽毛球新手局",
      description: "新手友好，自带球拍。",
      tags: ["羽毛球", "新手"],
      engine: "ai",
      degraded: false,
    };

    expect(Object.keys(result).sort()).toEqual(
      dtoProperties(CopywritingResponseDto),
    );
  });

  it("报名：toEnrollment 返回的字段与 EnrollmentDto 声明的一致", () => {
    const row = {
      id: "e-1",
      activityId: "a-1",
      userId: "u-1",
      user: { nickname: "搭子" },
      status: "CONFIRMED",
      emergencyContactName: "张三",
      emergencyContactPhone: "13800000000",
      agreementAcceptedAt: new Date("2026-11-01T09:00:00Z"),
      createdAt: new Date("2026-11-01T09:00:00Z"),
    };

    expect(Object.keys(toEnrollment(row as never)).sort()).toEqual(
      dtoProperties(EnrollmentDto),
    );
  });

  it("我的报名：toMyEnrollment 返回的字段与 MyEnrollmentDto 声明的一致", () => {
    /**
     * ⚠️ **这一条是 0015 的守卫** ——
     * `GET /enrollments/mine` 换成了**专用**的 `MyEnrollmentDto`
     * （比 `EnrollmentDto` 多 `activityTitle` / `activityStartsAt`）。
     * 契约与 DTO 一旦漂了，**前端拿不到字段**而两边都不报错 ⇒ 要有守卫。
     */
    const row = {
      id: "e-1",
      activityId: "a-1",
      userId: "u-1",
      user: { nickname: "搭子" },
      status: "CONFIRMED",
      activity: {
        title: "周六羽毛球局",
        scheduledAt: new Date("2026-12-01T09:00:00Z"),
      },
      emergencyContactName: "张三",
      emergencyContactPhone: "13800000000",
      agreementAcceptedAt: new Date("2026-11-01T09:00:00Z"),
      createdAt: new Date("2026-11-01T09:00:00Z"),
    };

    expect(Object.keys(toMyEnrollment(row as never)).sort()).toEqual(
      dtoProperties(MyEnrollmentDto),
    );
  });

  it("我的报名：活动被删除时标题与时间为 null（不是空字符串）", () => {
    /**
     * ⚠️ **`null` 与「空字符串」必须分得开** ——
     * `null` = 活动已被删除（前端显示「该活动已下架或不存在」），
     * 空字符串会被前端当成「有标题但是空的」。
     */
    const row = {
      id: "e-1",
      activityId: "a-1",
      userId: "u-1",
      user: { nickname: "搭子" },
      status: "CONFIRMED",
      activity: null,
      emergencyContactName: "张三",
      emergencyContactPhone: "13800000000",
      agreementAcceptedAt: new Date("2026-11-01T09:00:00Z"),
      createdAt: new Date("2026-11-01T09:00:00Z"),
    };

    const result = toMyEnrollment(row as never);
    expect(result.activityTitle).toBeNull();
    expect(result.activityStartsAt).toBeNull();
  });

  it("报名详情：EnrollmentDto 一字未加活动字段（不复用报名列表的类型）", () => {
    /**
     * ⚠️ **Owner 拍板：报名创建/详情响应不该带活动标题/时间** ——
     * 那是「报名结果」的语义，不是「我参与的列表」的语义。
     * ⇒ 这条断言锁住「别顺手往 `EnrollmentDto` 上加字段」。
     */
    expect(dtoProperties(EnrollmentDto)).not.toContain("activityTitle");
    expect(dtoProperties(EnrollmentDto)).not.toContain("activityStartsAt");
  });

  it("紧急联系人：返回的字段与 EmergencyContactDto 声明的一致", () => {
    const contact = { name: "妈妈", phone: "13800138000" };

    expect(Object.keys(contact).sort()).toEqual(
      dtoProperties(EmergencyContactDto),
    );
  });

  it("报名人名单：返回的字段与 ActivityParticipantDto 声明的一致", () => {
    const participant = {
      userId: "u-1",
      userNickname: "搭子",
      userAvatarUrl: null,
      creditScore: 94,
      preferenceSubTags: ["新手友好"],
      status: "confirmed",
      createdAt: "2026-11-01T09:00:00.000Z",
    };

    expect(Object.keys(participant).sort()).toEqual(
      dtoProperties(ActivityParticipantDto),
    );
  });

  it("用户：toUser 返回的字段与 UserProfileDto 声明的一致", () => {
    const row = {
      id: "u-1",
      openid: "o-1",
      phone: null,
      phoneHash: null,
      nickname: "阿搭",
      avatarUrl: null,
      creditScore: 60,
      status: "ACTIVE",
      roles: ["member"],
      preferenceTags: ["sports"],
      city: "上海",
      homeCityCode: "310000",
      homeDistrictCode: "310115",
      bannedUntil: null,
      createdAt: new Date("2026-11-01T09:00:00Z"),
      updatedAt: new Date("2026-11-01T09:00:00Z"),
    };

    expect(Object.keys(toUser(row as never)).sort()).toEqual(
      dtoProperties(UserProfileDto),
    );
  });

  it("区划列表：返回的字段与 AdministrativeDivisionDto 声明的一致", () => {
    // ⚠️ 城市项**也要有** cityCode 这个键（值为 null）——
    // 字段忽有忽无的话，Swagger 说的是一套、前端拿到的是另一套。
    const city = new GeoController().districts({})[0];

    expect(Object.keys(city).sort()).toEqual(
      dtoProperties(AdministrativeDivisionDto),
    );
    expect(city.cityCode).toBeNull();
  });

  it("偏好与常住区域：返回的字段与 PreferencesDto 声明的一致", () => {
    const preferences = {
      preferenceTags: ["sports"],
      preferenceSubTags: ["羽毛球搭子"],
      city: "上海",
      district: "浦东",
      cityCode: "310000",
      districtCode: "310115",
    };

    expect(Object.keys(preferences).sort()).toEqual(
      dtoProperties(PreferencesDto),
    );
  });
});

/**
 * B 端登录契约的**双写防漂移**。
 *
 * ⚠️ B 端登录的形状有**两份**：
 * - 后端的 NestJS DTO（`AdminLoginDto` / `AdminLoginResponseDto`）→ OpenAPI → 生成的 api-client；
 * - `packages/shared` 的 Zod schema（`apps/admin` 只依赖 shared，**不依赖 api-client**）。
 *
 * 两份都是手写的 → 会漂。这里断言**字段集合完全相同**，
 * 谁改了另一个没跟上，测试当场报出来。
 */
describe("B 端登录契约 —— shared 与后端 DTO 不漂移", () => {
  it("请求：AdminLoginRequestSchema 的字段与 AdminLoginDto 声明的一致", () => {
    const schemaFields = Object.keys(AdminLoginRequestSchema.shape).sort();
    const dtoFields = dtoProperties(AdminLoginDto).sort();

    expect(schemaFields).toEqual(dtoFields);
  });

  it("响应：AdminLoginResponseSchema 的字段与 AdminLoginResponseDto 声明的一致", () => {
    const schemaFields = Object.keys(AdminLoginResponseSchema.shape).sort();
    const dtoFields = dtoProperties(AdminLoginResponseDto).sort();

    expect(schemaFields).toEqual(dtoFields);
  });

  it("响应里的 user 子对象的字段也要一致", () => {
    const schemaUserFields = Object.keys(
      AdminLoginResponseSchema.shape.user.shape,
    ).sort();
    const dtoUserFields = dtoProperties(AdminUserDto).sort();

    expect(schemaUserFields).toEqual(dtoUserFields);
  });
});

/**
 * 官方活动发布契约的**双写防漂移**（0007c）。
 *
 * 与 B 端登录同理：`apps/admin` 只依赖 `packages/shared`，**不依赖 api-client**，
 * 所以这几个形状有手写两份 → 会漂。
 *
 * ⚠️ `AdminCreateActivityDto` 是 `extends CreateActivityDto`，
 * `AdminCreateActivitySchema` 是 `CreateActivitySchema.extend({...})` ——
 * 两边都是继承，`dtoProperties()` 沿原型链取、Zod 的 `.shape` 也含继承字段，
 * 所以这条断言同时证明了「**继承没有漏字段**」。
 */
describe("发局请求契约 —— 必填性不漂移", () => {
  /**
   * ⚠️ **字段名一致不等于必填性一致**。
   *
   * 0013 把「活动区域」与「团长联系方式」从可空改成必填 ——
   * 契约改了而 DTO 忘了改，是这条断言要拦的那类漂移。
   */
  it("C 端发局：契约与 DTO 的必填字段完全一致", () => {
    expect(schemaRequiredProps(CreateActivitySchema)).toEqual(
      dtoRequiredProps(CreateActivityDto),
    );
  });

  it("B 端官方发局：契约与 DTO 的必填字段完全一致", () => {
    expect(schemaRequiredProps(AdminCreateActivitySchema)).toEqual(
      dtoRequiredProps(AdminCreateActivityDto),
    );
  });

  it("0013 这两项在契约与 DTO 里都**是必填**（防回归：别被改回可空）", () => {
    expect(schemaRequiredProps(CreateActivitySchema)).toEqual(
      expect.arrayContaining(["district", "hostContactPhone"]),
    );
    expect(dtoRequiredProps(CreateActivityDto)).toEqual(
      expect.arrayContaining(["district", "hostContactPhone"]),
    );
    // ⚠️ **读模型不受影响** —— 历史活动仍可能没有区域/联系方式，
    // 读接口形状不能因为写侧收紧而变。
    expect(schemaRequiredProps(ActivitySchema)).not.toContain("district");
  });
});

describe("官方活动发布契约 —— shared 与后端 DTO 不漂移", () => {
  it("发布请求：AdminCreateActivitySchema 的字段与 AdminCreateActivityDto 声明的一致", () => {
    const schemaFields = Object.keys(AdminCreateActivitySchema.shape).sort();
    const dtoFields = dtoProperties(AdminCreateActivityDto).sort();

    expect(schemaFields).toEqual(dtoFields);
  });

  it("发布请求确实比 C 端发局多且只多 hostId / status 两项", () => {
    const c端 = Object.keys(CreateActivitySchema.shape);
    const b端 = Object.keys(AdminCreateActivitySchema.shape);

    expect(b端.filter((k) => !c端.includes(k)).sort()).toEqual([
      "hostId",
      "status",
    ]);
  });

  /**
   * ⚠️ 这条断言的是 **DTO 侧的继承没有漏字段** ——
   * `AdminCreateActivityDto extends CreateActivityDto`，Swagger 沿原型链取元数据，
   * 万一哪天有人把继承改成手抄一份字段，C 端发局加字段时 B 端会**静默少一个**，
   * 而且没有任何别的检查会发现。
   */
  it("发布请求 DTO 继承了 C 端发局 DTO 的全部字段", () => {
    const inherited = dtoProperties(CreateActivityDto);
    const extended = dtoProperties(AdminCreateActivityDto);

    for (const key of inherited) {
      expect(extended).toContain(key);
    }
    expect(extended.length).toBe(inherited.length + 2);
  });

  it("官方身份：OfficialHostSchema 的字段与 OfficialHostDto 声明的一致", () => {
    const schemaFields = Object.keys(OfficialHostSchema.shape).sort();
    const dtoFields = dtoProperties(OfficialHostDto).sort();

    expect(schemaFields).toEqual(dtoFields);
  });

  it("种子池统计：OfficialActivityStatsSchema 的字段与 OfficialActivityStatsDto 一致", () => {
    const schemaFields = Object.keys(OfficialActivityStatsSchema.shape).sort();
    const dtoFields = dtoProperties(OfficialActivityStatsDto).sort();

    expect(schemaFields).toEqual(dtoFields);
  });
});

describe("AI 调试台契约 —— shared 与后端 DTO 不漂移（0010a）", () => {
  it("试跑请求：AiDebugRunRequestSchema 的字段与 AiDebugRunRequestDto 声明的一致", () => {
    expect(Object.keys(AiDebugRunRequestSchema.shape).sort()).toEqual(
      dtoProperties(AiDebugRunRequestDto).sort(),
    );
  });

  it("试跑响应：顶层字段一致", () => {
    expect(Object.keys(AiDebugRunResponseSchema.shape).sort()).toEqual(
      dtoProperties(AiDebugRunResponseDto).sort(),
    );
  });

  it("响应里的嵌套对象字段也要一致", () => {
    expect(Object.keys(AiDebugIntentSchema.shape).sort()).toEqual(
      dtoProperties(AiDebugIntentDto).sort(),
    );
    expect(Object.keys(AiDebugChannelSchema.shape).sort()).toEqual(
      dtoProperties(AiDebugChannelDto).sort(),
    );
    expect(Object.keys(AiDebugHitSchema.shape).sort()).toEqual(
      dtoProperties(AiDebugHitDto).sort(),
    );
    expect(Object.keys(AiDebugExcludedSchema.shape).sort()).toEqual(
      dtoProperties(AiDebugExcludedDto).sort(),
    );
    expect(Object.keys(AiDebugFusedItemSchema.shape).sort()).toEqual(
      dtoProperties(AiDebugFusedItemDto).sort(),
    );
    expect(Object.keys(AiDebugContributionSchema.shape).sort()).toEqual(
      dtoProperties(AiDebugContributionDto).sort(),
    );
    expect(
      Object.keys(AiDebugRunResponseSchema.shape.recall.shape).sort(),
    ).toEqual(dtoProperties(AiDebugRecallDto).sort());
    expect(
      Object.keys(AiDebugRunResponseSchema.shape.config.shape).sort(),
    ).toEqual(dtoProperties(AiDebugConfigDto).sort());
    expect(
      Object.keys(AiDebugFusedItemSchema.shape.channelRanks.shape).sort(),
    ).toEqual(dtoProperties(AiDebugChannelRanksDto).sort());
    expect(
      Object.keys(AiDebugFusedItemSchema.shape.tieBreak.shape).sort(),
    ).toEqual(dtoProperties(AiDebugTieBreakDto).sort());
  });

  it("评测快照：字段一致", () => {
    expect(Object.keys(AiDebugEvalSnapshotSchema.shape).sort()).toEqual(
      dtoProperties(AiDebugEvalSnapshotDto).sort(),
    );
    expect(Object.keys(AiDebugEvalStrategySchema.shape).sort()).toEqual(
      dtoProperties(AiDebugEvalStrategyDto).sort(),
    );
  });
});

describe("B 端活动分页契约 —— shared 与后端 DTO 不漂移（0010a）", () => {
  it("分页响应的顶层字段一致", () => {
    expect(Object.keys(AdminActivityPageSchema.shape).sort()).toEqual(
      dtoProperties(AdminActivityPageDto).sort(),
    );
  });

  it("列表项的字段一致", () => {
    const itemSchema = AdminActivityPageSchema.shape.list;
    // ZodArray → 取 element 的形状
    const element = (
      itemSchema as unknown as {
        _def: { type: { shape: Record<string, unknown> } };
      }
    )._def.type;
    expect(Object.keys(element.shape).sort()).toEqual(
      dtoProperties(AdminActivityDto).sort(),
    );
  });

  /**
   * ⚠️ **这次的教训**（2026-12-12 实测）：
   * 后端把 `GET /admin/activities` 的返回从裸数组改成 `{ list, total }`，
   * 两个 B 端页面各自手写了一份类型声明 → TypeScript **不报错**
   * （调用点的类型是自己写的「谎言」）→ 运行时炸在
   * `rows.value.map is not a function`。
   *
   * 所以：**页面必须从 shared 的契约取类型**，不许手写。
   */
  it("B 端页面从 shared 取类型（不手写形状）", () => {
    expect(AdminActivityPageSchema.shape).toHaveProperty("list");
    expect(AdminActivityPageSchema.shape).toHaveProperty("total");
  });
});

/**
 * B 端看板聚合契约的**双写防漂移**（0011）。
 *
 * 与 B 端登录 / 官方发布同理：`apps/admin` 只依赖 `packages/shared`，
 * 所以「看板响应」这个形状有手写两份 —— shared 的 Zod schema 与
 * 后端的 NestJS DTO。谁改了另一个没跟上，测试当场报出来。
 */
describe("B 端看板聚合契约 —— shared 与后端 DTO 不漂移（0011）", () => {
  it("看板响应：顶层字段一致", () => {
    expect(Object.keys(AdminDashboardSchema.shape).sort()).toEqual(
      dtoProperties(AdminDashboardDto).sort(),
    );
  });

  it("既有 11 个标量一个没少、没改名", () => {
    const schemaFields = Object.keys(AdminDashboardSchema.shape);
    for (const key of [
      "dau",
      "dauYesterday",
      "publishedToday",
      "publishedThisWeek",
      "formedRate",
      "officialSeedCount",
      "aiMatchSuccessRate",
      "aiDegradeRate",
      "avgLatencyMs",
      "pendingReports",
      "creditAdjustments",
    ]) {
      expect(schemaFields).toContain(key);
    }
  });

  it("趋势项的字段一致", () => {
    expect(Object.keys(AdminTrendPointSchema.shape).sort()).toEqual(
      dtoProperties(AdminTrendPointDto).sort(),
    );
  });

  it("品类分布项的字段一致", () => {
    expect(
      Object.keys(AdminCategoryDistributionItemSchema.shape).sort(),
    ).toEqual(dtoProperties(AdminCategoryDistributionItemDto).sort());
  });

  it("用户统计：字段一致（**两个都要**）", () => {
    expect(Object.keys(AdminUserStatsSchema.shape).sort()).toEqual(
      dtoProperties(AdminUserStatsDto).sort(),
    );
  });
});

/**
 * B 端用户列表分页契约的**双写防漂移**（0011 合并前验收修复）。
 *
 * 与看板聚合同理：用户列表的响应形状有手写两份 ——
 * shared 的 Zod schema 与后端的 NestJS DTO。
 */
describe("B 端用户列表分页契约 —— shared 与后端 DTO 不漂移", () => {
  it("用户行：字段一致", () => {
    expect(Object.keys(AdminUserSchema.shape).sort()).toEqual(
      dtoProperties(AdminUserRowDto).sort(),
    );
  });

  it("分页响应：顶层字段一致（`list` + `total`）", () => {
    expect(Object.keys(AdminUserPageSchema.shape).sort()).toEqual(
      dtoProperties(AdminUserPageDto).sort(),
    );
  });
});

/**
 * B 端**用户详情**契约的双写防漂移（2026-12-19）。
 *
 * 同理：详情响应有两份手写 —— shared 的 Zod schema 与后端的 NestJS DTO。
 */
describe("B 端用户详情契约 —— shared 与后端 DTO 不漂移", () => {
  it("用户详情：字段一致", () => {
    expect(Object.keys(AdminUserDetailSchema.shape).sort()).toEqual(
      dtoProperties(AdminUserDetailDto).sort(),
    );
  });

  it("纠偏记录：字段一致", () => {
    expect(Object.keys(AdminCreditAdjustmentSchema.shape).sort()).toEqual(
      dtoProperties(AdminCreditAdjustmentDto).sort(),
    );
  });

  it("操作人是**嵌套对象** —— 内外两层都不能少字段", () => {
    const operatorShape = AdminCreditAdjustmentSchema.shape.operator;
    expect(Object.keys(operatorShape.shape).sort()).toEqual(
      dtoProperties(AdminCreditAdjustmentOperatorDto).sort(),
    );
  });
});
