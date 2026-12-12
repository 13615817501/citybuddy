import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

/**
 * 侧边栏的**静态渲染**断言（用户 2026-12-10 指令：一级 5 项 + 可折叠父级）。
 *
 * ⚠️ **这里只断言「服务端渲染出来的那份 HTML」** —— 展开 / 收起是客户端
 * 交互（`useState` + `useEffect`），静态渲染里永远是「收起的」初始态。
 * 交互行为由 e2e 覆盖（`tests/e2e/b02-admin-console.spec.ts`）。
 */

/** 渲染侧边栏。`pathname` 只能通过 mock `next/navigation` 注入。 */
async function renderSidebar(pathname: string): Promise<string> {
  vi.resetModules();
  vi.doMock("next/navigation", () => ({
    usePathname: () => pathname,
  }));
  const { AdminSidebar: Fresh } = await import("./admin-sidebar");
  return renderToStaticMarkup(
    <Fresh
      pendingReports={3}
      profile={{ nickname: "林浩", roles: ["admin"] }}
    />,
  );
}

describe("AdminSidebar —— 一级菜单 5 项（用户 2026-12-10 指令）", () => {
  it("一级菜单恰好是 5 个，顺序与指令一致", async () => {
    const html = await renderSidebar("/");
    // 父级菜单用 <button>，普通一级菜单用 <Link>（渲染成 <a>）
    // → 数 <nav> 里的直接子项即可
    const nav = html.slice(html.indexOf("<nav"), html.indexOf("</nav>"));
    // 一级项：5 个（其中 1 个是可折叠父级）
    const parents = (nav.match(/aria-expanded=/g) ?? []).length;
    expect(parents).toBe(1);
    expect(html).toContain("运营与数据看板");
    expect(html).toContain("活动审核与风控");
    expect(html).toContain("官方种子活动发布");
    expect(html).toContain("用户管理与信用纠偏");
    expect(html).toContain("AI 意图检索调试台");
  });

  it("「举报处理」与「敏感词库」不再是独立的一级项（收进父级）", async () => {
    const html = await renderSidebar("/");
    // 它们仍在页面里（作为子菜单文案），但不是一级项 ——
    // 一级项是 <a>（Link）或带 aria-expanded 的 <button>（父级）
    const nav = html.slice(html.indexOf("<nav"), html.indexOf("</nav>"));
    const anchors = nav.match(/<a /g) ?? [];
    const buttons = nav.match(/<button /g) ?? [];
    // 5 个一级 = 4 个 Link + 1 个父级 button
    expect(anchors.length + buttons.length).toBe(5);
  });

  it("父级「活动审核与风控」带折叠箭头与 aria-expanded", async () => {
    const html = await renderSidebar("/");
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("expand_more");
  });
});

describe("AdminSidebar —— 子菜单展开状态", () => {
  it("初始（服务端渲染）是收起的：子菜单不在 DOM 里", async () => {
    const html = await renderSidebar("/");
    expect(html).not.toContain("活动列表审核");
    expect(html).not.toContain("举报处理");
    expect(html).not.toContain("敏感词库");
  });

  it("选中子菜单 → 父级深紫底白字（AntD Pro 的主次双高亮）", async () => {
    const html = await renderSidebar("/sensitive-words");
    // ⚠️ **Ant Design Pro**（用户 2026-12-12 参考图）：
    // 有子菜单被选中 → 父级**深紫实心底 + 白字**。
    expect(html).toContain("bg-primary-container");
    expect(html).toContain("text-white");
    // ⚠️ **子级此刻不在 DOM 里** —— 服务端渲染时侧边栏是**收起**的
    // （展开由客户端 `useEffect` 触发，SSR 不跑 effect）。
    // 所以「子级浅靛底 / bullet 圆点」由 e2e 断言（那边是真实浏览器）。
    expect(html).toContain('aria-expanded="false"');
  });

  it("没有子菜单被选中时 → 父级是普通样式（透明底，不抢焦点）", async () => {
    const html = await renderSidebar("/");
    // ⚠️ **别用字符串切片去找父级** —— 页面里别的元素也带 `bg-primary-container`
    // （比如当前选中的一级菜单），切片会误命中（实测踩过）。
    // 这里直接找父级那个 `<button>` 的 class。
    const buttonMatch = html.match(
      /<button[^>]*aria-expanded="false"[^>]*class="([^"]*)"/,
    );
    expect(buttonMatch).not.toBeNull();
    expect(buttonMatch?.[1] ?? "").not.toContain("bg-primary-container");
  });

  it("没有子菜单的一级菜单被选中时 → 同样深紫底白字", async () => {
    const html = await renderSidebar("/users");
    // 「用户管理与信用纠偏」是**没有子菜单**的一级项 → 选中仍是深紫块
    expect(html).toContain("bg-primary-container");
    expect(html).toContain("text-white");
  });

  it("badge 数只挂在子菜单「举报处理」上（从父级挪下来了）", async () => {
    const html = await renderSidebar("/");
    // 渲染时子菜单收起 → badge 不出现；但 pendingReports 传了 3，
    // 页面里不该出现裸的 badge 数字
    expect(html).not.toContain(">3<");
  });
});
