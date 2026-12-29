import { describe, expect, it } from "vitest";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ActivityCard from "@/components/activity-card.vue";
import PlazaCard from "@/components/plaza-card.vue";
import { ACTIVITY_COVER_PLACEHOLDER } from "@/constants/placeholders";

/**
 * 封面兜底的组件级单测（0014）。
 *
 * ## 这条测试钉的是什么
 *
 * **种子封面装配之后，「对象不存在 / 加载失败」仍然要落到设计系统内的渐变占位图** ——
 * 不能是空白，也不能是破图图标（小程序端根本没有破图图标，只有一个空框）。
 *
 * ⚠️ **为什么这条是 0014 的验收前提**：0014 让种子活动**有**了封面，
 * 但对象存储随时可能不可用 / 对象可能被清掉 ⇒ 「没有封面」是**常态路径**，
 * 不是异常路径。占位图兜底坏了 ⇒ 演示当场出现一排空框。
 *
 * ## 为什么用 SSR 渲染而不是 mount
 *
 * `mount()` 需要 DOM 环境（jsdom / happy-dom）—— 仓库里**没有**这两个依赖，
 * 而为了这一条测试新增一个依赖不划算（`AGENTS.md`：新增依赖前先问）。
 * ⇒ 用 vue 自带的 `vue/server-renderer` 做 SSR 渲染：
 * 同样能验证「模板分支选对了没有」（渲染出的 `src` 是占位图还是真实地址）。
 *
 * ## 「图片加载失败」那条分支在哪验
 *
 * SSR 渲染**触发不了** `@error` 事件 ⇒ 那条分支由**真浏览器**的 e2e 覆盖
 * （`tests/e2e/c02-discovery.spec.ts`：「卡片封面：字段为空与图片加载失败都落到占位图」）。
 * 本文件额外用一条**源码级断言**钉住「两张卡片都还挂着 `@error` 处理器」——
 * 防止以后有人删掉那个绑定（而这条分支在 SSR 里看不见）。
 */

/** 造一个活动（字段与 `ActivityDto` 一致，省略用不上的）。 */
function item(coverUrl: string | null) {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    hostId: "00000000-0000-4000-8000-000000000020",
    hostNickname: "林小晨",
    hostCreditScore: 96,
    hostRatingAverage: 4.9,
    hostRatingCount: 12,
    isOfficial: true,
    title: "周六滨江羽毛球新手局",
    coverUrl,
    description: "新手友好，包场地",
    category: "sports",
    tags: ["羽毛球"],
    city: "上海",
    district: "浦东",
    cityCode: "310000",
    districtCode: "310115",
    address: "滨江大道 100 号",
    latitude: 31.226,
    longitude: 121.501,
    scheduledAt: new Date(Date.now() + 3 * 86400_000).toISOString(),
    endsAt: new Date(Date.now() + 3 * 86400_000 + 7200_000).toISOString(),
    durationMinutes: 120,
    capacity: 8,
    enrolledCount: 5,
    feeMode: "fixed",
    feeCents: 4000,
    status: "open",
    joinable: true,
    joinBlockReason: null,
    matchReason: "离你不远，周末正好有空",
  };
}

/** SSR 渲染一个组件，返回 HTML 字符串。 */
async function render(
  component: unknown,
  props: Record<string, unknown>,
): Promise<string> {
  const app = createSSRApp({
    render: () => h(component as never, props),
  });
  return renderToString(app);
}

describe("封面兜底：对象不存在时落到设计系统内的渐变占位图", () => {
  it("广场卡片：coverUrl 为空 ⇒ 渲染占位图", async () => {
    const html = await render(PlazaCard, { item: item(null) });
    expect(html).toContain("activity-cover");
    expect(html).not.toContain("/activities/2026/01/");
  });

  it("广场卡片：coverUrl 有值 ⇒ 渲染那张真实封面", async () => {
    const url =
      "http://localhost:9000/citybuddy/activities/2026/01/00000000-0000-4000-8000-000000000001.png";
    const html = await render(PlazaCard, { item: item(url) });
    expect(html).toContain(url);
    expect(html).not.toContain("activity-cover");
  });

  it("找局卡片：coverUrl 为空 ⇒ 渲染占位图", async () => {
    const html = await render(ActivityCard, { item: item(null) });
    expect(html).toContain("activity-cover");
  });

  it("找局卡片：coverUrl 有值 ⇒ 渲染那张真实封面", async () => {
    const url =
      "http://localhost:9000/citybuddy/activities/2026/01/00000000-0000-4000-8000-000000000001.png";
    const html = await render(ActivityCard, { item: item(url) });
    expect(html).toContain(url);
    expect(html).not.toContain("activity-cover");
  });

  it("两张卡片都还挂着「加载失败」的处理器（SSR 触发不了 @error，只能静态钉住）", () => {
    for (const name of ["plaza-card.vue", "activity-card.vue"]) {
      const source = readFileSync(
        join(__dirname, "..", "src", "components", name),
        "utf8",
      );
      expect(source, `${name} 仍要处理图片加载失败`).toContain("@error=");
      expect(source, `${name} 仍要引用占位图常量`).toContain(
        "ACTIVITY_COVER_PLACEHOLDER",
      );
    }
  });

  it("占位图常量指向设计系统内的渐变占位图", () => {
    expect(ACTIVITY_COVER_PLACEHOLDER).toContain("activity-cover");
  });
});
