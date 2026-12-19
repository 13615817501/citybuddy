/**
 * 封禁到期时间 —— **纯函数**（可单测，不碰 React）。
 *
 * ## 为什么单独一个模块
 *
 * 规范（`harness/conventions/b-end-form-validation.md` §2）要求
 * 「校验规则写在可单测的纯函数里」：同一个判断被
 * 「失焦查格式 / 提交全扫 / 输入清错」三处复用，
 * 各写一遍必然漂。
 *
 * ## 时区口径
 *
 * - **输入**：本地时区的「日期 + 时间」（`YYYY-MM-DD` + `HH:mm`）——
 *   运营看到的就是本地时间，不跟 UTC 打架；
 * - **提交**：转成 ISO（UTC）给后端 —— 存的是绝对时刻，不会因为服务器时区漂；
 * - **回显**：再转回本地时间展示（与运营选的一致）。
 *
 * ⚠️ `new Date("2026-12-31T23:59")`（不带时区）按**本地时区**解析 ✓；
 * 带 `Z` 的字符串才是 UTC —— 两者混用是「差 8 小时」的经典来源。
 */

/** 到期时间的输入形态（本地时区）。 */
export interface BanExpiryInput {
  /** 永久封禁（不传到期时间） */
  permanent: boolean;
  /** 日期（`YYYY-MM-DD`） */
  date: string;
  /** 时间（`HH:mm`） */
  time: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** 把「本地日期 + 本地时间」拼成 Date（本地时区）；非法返回 null。 */
export function localDateTime(date: string, time: string): Date | null {
  if (!DATE_RE.test(date.trim()) || !TIME_RE.test(time.trim())) return null;
  const parsed = new Date(`${date.trim()}T${time.trim()}:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * 校验到期时间 —— 返回红字（`undefined` = 通过）。
 *
 * ⚠️ **永久封禁没有到期时间，也就没有错** —— 这是默认态。
 */
export function validateBanExpiry(
  input: BanExpiryInput,
  now: Date = new Date(),
): string | undefined {
  if (input.permanent) return undefined;
  if (!input.date.trim()) return "请选择封禁到期日期";
  if (!input.time.trim()) return "请选择封禁到期时间";
  const parsed = localDateTime(input.date, input.time);
  if (!parsed) return "到期时间格式不正确";
  if (parsed.getTime() <= now.getTime()) {
    return "封禁到期时间必须晚于当前时间";
  }
  return undefined;
}

/**
 * 到期时间 → ISO（UTC）。
 *
 * ⚠️ **永久封禁返回 null** —— 调用方据此**不传** `until`，
 * 后端收到 `until = undefined` 就是「永久」。
 */
export function banExpiryToIso(input: BanExpiryInput): string | null {
  if (input.permanent) return null;
  const parsed = localDateTime(input.date, input.time);
  if (!parsed) return null;
  return parsed.toISOString();
}

/** 快捷封禁时长（1 天 / 7 天 / 30 天）—— 返回本地的日期 + 时间。 */
export function banExpiryQuick(
  days: number,
  now: Date = new Date(),
): { date: string; time: string } {
  // ⚠️ **截到分后再 +1 分钟** —— 「现在 + 1 天」若落在同一分钟内，
  // 提交时可能已经是过去时间（毫秒级差），会被校验拦下。
  const target = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
  target.setSeconds(0, 0);
  target.setMinutes(target.getMinutes() + 1);
  const pad = (n: number) => `${n}`.padStart(2, "0");
  return {
    date: `${target.getFullYear()}-${pad(target.getMonth() + 1)}-${pad(target.getDate())}`,
    time: `${pad(target.getHours())}:${pad(target.getMinutes())}`,
  };
}

/**
 * ISO → 本地展示（`2026-12-31 23:59`）。
 *
 * ⚠️ **按本地时区展示** —— 运营填的是本地时间，回显就该是本地时间。
 */
export function formatBanExpiry(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  const pad = (n: number) => `${n}`.padStart(2, "0");
  return (
    `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}` +
    ` ${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`
  );
}
