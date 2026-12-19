"use client";

import { useCallback, useEffect, useState } from "react";
import type { AdminCreditAdjustment, AdminUserDetail } from "@citybuddy/shared";
import { Drawer } from "@citybuddy/ui";
import { fetchUserDetail } from "./actions";

/**
 * 用户详情（右侧抽屉）—— **「事后追溯」的入口**。
 *
 * ## 为什么要有它
 *
 * 此前纠偏的原因**只在纠偏弹窗里填一次**，填完就没了：
 * 三个月后有人问「这个用户为什么是 77 分」，谁也答不上来。
 * 所以纠偏记录要**能查**（`credit_adjustments` 一直都在库里），
 * 并且**列表页给一个入口** —— 不然记录躺在库里等于没有。
 *
 * ## 数据是**按需取**的
 *
 * ⚠️ 列表接口**不**返回纠偏历史 —— 列表要分页，不能拖着几十条记录跑。
 * 打开抽屉时才按用户取一次（`fetchUserDetail`）。
 *
 * ## 手机号**始终是掩码**
 *
 * ⚠️ 完整手机号要单独权限 + 审计，本期不给 —— 抽屉里也只画掩码。
 */

/** 纠偏记录的状态 → 徽章样式与文案。 */
const STATUS_META: Record<
  AdminCreditAdjustment["status"],
  { label: string; className: string }
> = {
  ACTIVE: {
    label: "生效中",
    className: "bg-tertiary-container/10 text-tertiary-container",
  },
  EXPIRED: {
    label: "已过期 · 已回归自动算分",
    className: "bg-surface-container-highest text-on-surface-variant",
  },
  REVOKED: {
    label: "已撤销",
    className: "bg-error-container/10 text-error",
  },
};

/** 本地时间到分钟 —— 纠偏记录里的时刻，运营看的是本地时间。 */
function localTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function UserDetailButton({
  id,
  nickname,
  phone,
}: {
  id: string;
  nickname: string;
  /** 列表里已经是掩码的手机号（无手机号是 `-`） */
  phone: string;
}) {
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<AdminUserDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  /**
   * 复制用户 ID —— **完整值不铺在面板上**，要用的自己复制。
   *
   * ⚠️ 剪贴板 API 在非安全上下文（http 的非 localhost）不可用 →
   * 失败时**不报错**（ID 本来就在 `title` 里，悬停可见）。
   */
  async function copyId(id: string) {
    try {
      await navigator.clipboard.writeText(id);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    const result = await fetchUserDetail(id);
    if (!result.ok || !result.detail) {
      setError(result.message ?? "用户详情加载失败");
      setDetail(null);
    } else {
      setDetail(result.detail);
    }
    setLoading(false);
  }, [id]);

  // 打开时取数（**按需** —— 列表页不预取详情）
  useEffect(() => {
    if (!open) return;
    void load();
  }, [open, load]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-8 items-center gap-space-xs whitespace-nowrap rounded-full bg-surface-container-high px-space-md font-label-md text-label-md text-on-surface transition-all hover:opacity-80 active:scale-95"
      >
        <span className="material-symbols-outlined text-[16px]">
          visibility
        </span>
        详情
      </button>

      <Drawer
        open={open}
        onClose={() => setOpen(false)}
        title={nickname}
        /* ⚠️ **顶部必须能认对人** —— 昵称 + 掩码手机号，
           免得两个同名用户调错了人。 */
        subtitle={`${phone} · 信用分 ${detail?.creditScore ?? "-"}`}
        width="max-w-xl"
      >
        {loading ? (
          <p className="font-body-sm text-body-sm text-on-surface-variant">
            加载中…
          </p>
        ) : error ? (
          <div className="flex items-center justify-between gap-space-md rounded bg-error-container px-space-md py-space-sm">
            <p className="font-body-sm text-body-sm text-on-error-container">
              {error}
            </p>
            <button
              type="button"
              onClick={() => void load()}
              className="shrink-0 rounded-full bg-white/20 px-space-sm py-1 font-label-sm text-label-sm text-on-error-container"
            >
              重试
            </button>
          </div>
        ) : detail ? (
          <div className="flex flex-col gap-space-xl">
            {/* 基础信息 */}
            <section className="flex flex-col gap-space-sm">
              <h3 className="font-label-md text-label-md text-on-surface-variant">
                基础信息
              </h3>
              <dl className="grid grid-cols-2 items-start gap-x-space-lg gap-y-space-sm">
                <DetailRow label="昵称" value={detail.nickname} />
                <DetailRow
                  label="状态"
                  value={detail.status === "BANNED" ? "已封禁" : "正常"}
                />
                {/* ⚠️ **手机号始终掩码** —— 完整号码要单独权限 + 审计 */}
                <DetailRow label="手机号" value={detail.phone} mono />
                <DetailRow
                  label="注册时间"
                  value={localTime(detail.createdAt)}
                />
                <DetailRow
                  label="当前信用分"
                  value={String(detail.creditScore)}
                />
                <DetailRow
                  label="系统算分"
                  value={String(detail.autoCreditScore)}
                />
              </dl>
            </section>

            {/* 信用纠偏记录 */}
            <section className="flex flex-col gap-space-sm">
              <h3 className="font-label-md text-label-md text-on-surface-variant">
                信用纠偏记录
                <span className="ml-space-xs font-body-sm text-body-sm text-on-surface-variant">
                  共 {detail.adjustments.length} 条
                </span>
              </h3>
              {detail.adjustments.length === 0 ? (
                <p className="font-body-sm text-body-sm text-on-surface-variant">
                  这个用户还没有人工纠偏记录 —— 当前分没有经过人工调整。
                </p>
              ) : (
                <ul className="flex flex-col gap-space-sm">
                  {detail.adjustments.map((item) => (
                    <AdjustmentItem key={item.id} item={item} />
                  ))}
                </ul>
              )}
            </section>

            {/* ⚠️ **用户 ID 降级到次要位置**（用户 2026-12-19 反馈）：
                基础信息区只留运营要看的字段 —— 一整行平铺 UUID
                太工程师视角，也挤掉了真正要看的东西。
                这里放小字等宽、**截断**，旁边一个「复制」按钮拿完整值。 */}
            <footer className="flex items-center gap-space-sm border-t border-surface-container pt-space-sm">
              <span className="shrink-0 font-label-sm text-label-sm text-on-surface-variant">
                用户 ID
              </span>
              <span
                title={detail.id}
                className="min-w-0 flex-1 truncate font-mono text-label-sm text-on-surface-variant"
              >
                {detail.id}
              </span>
              <button
                type="button"
                onClick={() => void copyId(detail.id)}
                className="shrink-0 rounded-full bg-surface-container-high px-space-sm py-1 font-label-sm text-label-sm text-on-surface transition-colors hover:bg-surface-container-highest"
              >
                {copied ? "已复制" : "复制 ID"}
              </button>
            </footer>
          </div>
        ) : null}
      </Drawer>
    </>
  );
}

/** 一行「标签 / 值」—— 标签贴左，值紧跟其后（不是甩到行的另一头）。 */
function DetailRow({
  label,
  value,
  mono,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="flex items-baseline gap-space-sm">
      <dt className="shrink-0 font-body-sm text-body-sm text-on-surface-variant">
        {label}
      </dt>
      <dd
        className={`truncate font-body-sm text-body-sm text-on-surface ${mono ? "font-mono" : ""}`}
      >
        {value}
      </dd>
    </div>
  );
}

/**
 * 一条纠偏记录 —— 时间 / 绝对值 / 原因 / 有效期 / 状态 / 操作人。
 *
 * ⚠️ **过期与撤销的记录也在列表里**（不删）—— 它们是审计痕迹；
 * 状态徽章说清「已过期 · 已回归自动算分」，别让人以为分还停在那个值上。
 */
function AdjustmentItem({ item }: { item: AdminCreditAdjustment }) {
  const meta = STATUS_META[item.status];
  return (
    <li className="rounded-DEFAULT border border-outline-variant/50 p-space-md">
      <div className="flex items-start justify-between gap-space-sm">
        <span className="font-body-sm text-body-sm text-on-surface-variant">
          {localTime(item.createdAt)}
        </span>
        <span
          className={`shrink-0 rounded-full px-space-xs py-0.5 font-label-sm text-label-sm ${meta.className}`}
        >
          {meta.label}
        </span>
      </div>

      <div className="mt-space-xs flex flex-wrap items-baseline gap-x-space-sm gap-y-1">
        <span className="font-display-stat text-headline-sm text-on-surface">
          {item.scoreBefore === null ? item.score : item.scoreBefore} →{" "}
          {item.scoreAfter}
        </span>
        <span className="font-body-sm text-body-sm text-on-surface-variant">
          绝对值 {item.score}
        </span>
      </div>

      <p className="mt-space-xs font-body-sm text-body-sm text-on-surface">
        {item.reason}
      </p>

      <div className="mt-space-xs flex flex-wrap items-center gap-x-space-md gap-y-1 font-body-sm text-body-sm text-on-surface-variant">
        <span>有效期至 {localTime(item.expiresAt)}</span>
        <span>操作人 {item.operator.nickname}</span>
      </div>
    </li>
  );
}
