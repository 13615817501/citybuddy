# `@citybuddy/ui` —— B 端共享 UI 组件

> **只放「跨页面复用」的组件**，且**不依赖任何 app**（没有 `next/*`、没有 `@/lib/*`）。
> 依赖 Next 的组件放 `apps/admin/src/components/ui/`（见下方「边界」）。

## 放什么

| 组件                                       | 作用                                   | 关键约束（都在组件注释里写清了）                                  |
| ------------------------------------------ | -------------------------------------- | ----------------------------------------------------------------- |
| `Table` / `TableHead` / `Th`               | 表格 + **强制吸顶**表头                | 表头底色必须不透明；`z-20` 低于顶栏 `z-30`                        |
| `TableCard` / `TableFooter` / `TableEmpty` | 表格卡片容器 + 贴底分页器 + 居中空状态 | **不加 `min-h`** —— 高度由数据行数撑开                            |
| `Card` / `CardHeader`                      | 卡片与卡片标题区                       | 白底 + 微阴影 + 圆角                                              |
| `Badge`                                    | 彩色胶囊徽章                           | 圆点 + 文字（不靠纯颜色表达状态）                                 |
| `Drawer`                                   | 右侧抽屉                               | 标题区 `shrink-0` + `z-10`；内容区 `relative z-0`；滚动穿透双保险 |
| `Pagination`                               | 分页器                                 | 总条数 + 页码 + 每页条数 + 跳页                                   |

## 边界（重要）

- **`packages/ui` 里不许出现 `next/link` / `next/navigation`** —— 这个包没有 Next 依赖。
  依赖 Next 的组件（如「切 Tab 即归位」的 `FilterTabs`、翻页归位的 `TablePager`）放在
  **`apps/admin/src/components/ui/`**，它们 import 本包的纯组件。
- **颜色一律用 B 端设计 token**（`primary` / `secondary` / `tertiary` /
  `surface-container-*`），不硬编码 hex —— `apps/admin/tailwind.config.ts` 是唯一事实源。
  ⚠️ 组件类名里的 token 必须写**字面量**（Tailwind JIT 按源码文本生成）。

## 机械守卫

`packages/ui` 的 `lint` 会跑两个脚本（都在 `scripts/`）：

- `check-ui-client-boundary.mjs` —— 用了 hook 却没标 `"use client"`（会被 Server Component
  引入 → 构建报「This React Hook only works in a Client Component」，实测整个页面 500）；
  反过来标了却没用 hook（多此一举，会把整棵子树塞进客户端 bundle）。
- `check-b-end-table-sticky.mjs` —— 表格外层不许是滚动容器（`overflow-x-auto` /
  `overflow-hidden` 会让 `position: sticky` 相对外层定位 → **表头静默飞出屏幕**），
  且必须用 `overflow-x-clip`；页面里也不许手写 `<thead>`（手写就漏吸顶）。

```bash
pnpm --filter @citybuddy/ui lint
```

## 用法

```tsx
import {
  Badge,
  Card,
  CardHeader,
  Table,
  TableCard,
  TableHead,
} from "@citybuddy/ui";

<TableCard id="filter-tabs-target">
  <Table>
    <TableHead>
      <tr>
        <th>列名</th>
      </tr>
    </TableHead>
    <tbody>{/* … */}</tbody>
  </Table>
</TableCard>;
```

⚠️ **表格外层不要写 `overflow-x-auto`** —— 见上方守卫的说明。
