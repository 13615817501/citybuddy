import { Injectable, Logger } from "@nestjs/common";
import { AiServiceClient } from "../../common/ai/ai-service.client";
import { claimedContentTypeOf } from "../../common/constants/cover-keys";
import { StorageService } from "../storage/storage.service";
import {
  matchSensitiveWords,
  type ExtraBlockedWord,
  type ModerationCategory,
} from "./sensitive-words";
import { SensitiveWordLibraryService } from "./sensitive-word-library.service";

/** 语义判定的超时（毫秒）。 */
const TEXT_TIMEOUT_MS = 8000;
/** 视觉判定要多传一张图，超时给得宽一些。 */
const IMAGE_TIMEOUT_MS = 12000;

/**
 * 合规判定结果。
 *
 * `degraded` 的含义是「**某一层没跑成**」——
 * 它和 `passed` 是两件事：「没查出来」不等于「查过了没问题」。
 */
export interface ModerationOutcome {
  /** 是否通过（false = 判违规） */
  passed: boolean;
  /** 命中了什么（给用户看「哪里不合规」） */
  hits: string[];
  /** 命中的分类 */
  categories: string[];
  /** 是否走了降级路径（某一层缺席） */
  degraded: boolean;
}

/** 文本判定的输入。 */
export interface TextModerationInput {
  title: string;
  description?: string;
  tags?: string[];
}

/**
 * 合规判定编排。
 *
 * **两层**（design.md D2）：
 * 1. **规则层**（本地，永远可用）—— 命中即拒，**不再调 AI**（省钱也省时间）；
 * 2. **语义层**（AI 服务）—— 兜规则层抓不到的变体；不可用时**放行并记录降级**。
 *
 * **拦截口径在这一侧，判定能力在 AI 服务那一侧**（design.md D1）：
 * AI 服务只回答「违规吗」，「拦不拦、用什么错误码」由这里决定。
 */
@Injectable()
export class ModerationService {
  private readonly logger = new Logger(ModerationService.name);

  constructor(
    private readonly ai: AiServiceClient,
    private readonly storage: StorageService,
    private readonly wordLibrary: SensitiveWordLibraryService,
  ) {}

  /**
   * 取运营维护的敏感词。
   *
   * **读失败不阻断发局** —— 降级为「只查静态表」。
   *
   * ⚠️ **为什么不抛**：词库是**增量**，静态表才是**保底**。
   * 词库读不到 → 运营新配的词这一轮不生效，但**硬命中那层永远在**
   * （AI 挂了也拦得住 —— 这正是这层存在的理由）。
   * 反过来（读失败就放行一切）等于把保底也关掉了。
   *
   * ⚠️ **但要记降级** —— 「没查出来」不等于「查过了没问题」。
   */
  private async loadExtraWords(): Promise<{
    words: ExtraBlockedWord[];
    degraded: boolean;
  }> {
    try {
      return {
        words: await this.wordLibrary.getEnabledWords(),
        degraded: false,
      };
    } catch (error: unknown) {
      this.logger.warn(
        `sensitive-word-library.unavailable error=${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return { words: [], degraded: true };
    }
  }

  /**
   * 判定活动文案（标题 + 描述 + 标签）。
   *
   * **规则层命中就短路** —— 没必要再花钱调模型。
   */
  async checkText(
    input: TextModerationInput,
    options: { deadline?: number } = {},
  ): Promise<ModerationOutcome> {
    const text = [input.title, input.description ?? "", ...(input.tags ?? [])]
      .filter(Boolean)
      .join("\n");

    const { words: extraWords, degraded: libraryDegraded } =
      await this.loadExtraWords();
    const rules = matchSensitiveWords(text, extraWords);
    if (rules.hits.length > 0) {
      return {
        passed: false,
        hits: rules.hits,
        categories: rules.categories,
        // 词库读不到时**仍然标记降级** —— 静态表拦住了，但运营配的那部分没参与
        degraded: libraryDegraded,
      };
    }

    try {
      const payload = await this.ai.post(
        "/moderation/text",
        {
          title: input.title,
          description: input.description ?? "",
          tags: input.tags ?? [],
        },
        { timeoutMs: TEXT_TIMEOUT_MS, deadline: options.deadline },
      );
      const verdict = this.parseVerdict(payload);
      if (!verdict) {
        // 契约对不上 —— 当成「语义层缺席」，不猜
        this.logger.warn("moderation.text-contract-mismatch");
        return {
          passed: true,
          hits: [],
          categories: [],
          degraded: true,
        };
      }
      if (!verdict.available) {
        return {
          passed: true,
          hits: [],
          categories: [],
          degraded: true,
        };
      }
      return {
        passed: verdict.verdict === "pass",
        hits: verdict.reasons,
        categories: verdict.categories,
        degraded: libraryDegraded,
      };
    } catch (error: unknown) {
      this.logger.warn(
        `moderation.text-degraded error=${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return {
        passed: true,
        hits: [],
        categories: [],
        degraded: true,
      };
    }
  }

  /**
   * 判定封面图。
   *
   * 三步：读回文件 → **规则层校验真实类型** → 视觉判定内容。
   *
   * **降级**：文件读不到 / 视觉判定不可用 → 放行并记录降级。
   */
  async checkCoverImage(
    coverKey: string,
    title = "",
    options: { deadline?: number } = {},
  ): Promise<ModerationOutcome> {
    let bytes: Buffer;
    try {
      bytes = await this.storage.getObjectBytes(coverKey);
    } catch (error: unknown) {
      this.logger.warn(
        `moderation.cover-unreadable coverKey=${coverKey} error=${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return { passed: true, hits: [], categories: [], degraded: true };
    }

    // 规则层：文件头（magic bytes）必须与 key 声称的类型一致 ——
    // 否则「把违规内容改名成 .jpg 直传」就绕过了所有检查。
    const actualType = detectImageType(bytes);
    const claimedType = claimedContentTypeOf(coverKey);
    if (!actualType || (claimedType && actualType !== claimedType)) {
      return {
        passed: false,
        hits: ["封面图文件类型与声明不一致"],
        categories: ["other"],
        degraded: false,
      };
    }

    try {
      const payload = await this.ai.post(
        "/moderation/image",
        {
          image_base64: bytes.toString("base64"),
          content_type: actualType,
          cover_key: coverKey,
          title,
        },
        { timeoutMs: IMAGE_TIMEOUT_MS, deadline: options.deadline },
      );
      const verdict = this.parseVerdict(payload);
      if (!verdict || !verdict.available) {
        return { passed: true, hits: [], categories: [], degraded: true };
      }
      return {
        passed: verdict.verdict === "pass",
        hits: verdict.reasons,
        categories: verdict.categories,
        degraded: false,
      };
    } catch (error: unknown) {
      this.logger.warn(
        `moderation.cover-degraded coverKey=${coverKey} error=${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return { passed: true, hits: [], categories: [], degraded: true };
    }
  }

  /**
   * 解析 AI 服务的判定结果。
   *
   * **形状对不上就返回 `null`** —— 不做「宽松解析」：
   * 把一份不认识的结构当成「通过」，等于把契约漂移变成静默失效。
   */
  private parseVerdict(payload: unknown): {
    verdict: "pass" | "reject";
    categories: string[];
    reasons: string[];
    available: boolean;
  } | null {
    if (typeof payload !== "object" || payload === null) return null;
    const raw = payload as Record<string, unknown>;
    const verdict = raw.verdict;
    if (verdict !== "pass" && verdict !== "reject") return null;
    if (typeof raw.available !== "boolean") return null;
    return {
      verdict,
      categories: this.stringList(raw.categories),
      reasons: this.stringList(raw.reasons),
      available: raw.available,
    };
  }

  private stringList(value: unknown): string[] {
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is string => typeof item === "string");
  }
}

/**
 * 判定文件的**真实类型**（magic bytes）。
 *
 * **为什么不能信扩展名**：key 的扩展名是签发时按客户端上报的 `contentType`
 * 拼出来的，客户端可以撒谎 —— 把违规内容改名成 `.jpg` 直传，
 * 靠扩展名判断等于没判。
 *
 * 认不出来的返回 `null`（= 不合规，不能当成「某种没见过的合法格式」放过）。
 */
export function detectImageType(bytes: Buffer): string | null {
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return "image/png";
  }
  if (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

/** 分类的对外形状（与 `packages/shared` 的 `SensitiveWord.category` 一致）。 */
export type { ModerationCategory };
