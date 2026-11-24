import { matchSensitiveWords } from "../src/modules/moderation/sensitive-words";
import { SensitiveWordLibraryService } from "../src/modules/moderation/sensitive-word-library.service";
import { ModerationService } from "../src/modules/moderation/moderation.service";
import type { PrismaService } from "../src/prisma/prisma.service";
import type { AiServiceClient } from "../src/common/ai/ai-service.client";
import type { StorageService } from "../src/modules/storage/storage.service";

/**
 * 敏感词库接库（0007 · `trust-safety` 的 T2）。
 *
 * 覆盖三件事：
 * 1. **库里的词能拦住发局** —— 以前运营加的词对发局零影响（死控件）；
 * 2. **停用后不拦** —— 停用是软禁用，停用立刻生效；
 * 3. **词库读取失败时静态词仍生效** —— 静态表是保底（AI 挂了也拦得住）。
 */

describe("规则层 —— 运营词库里的词按硬命中处理", () => {
  it("传入的额外词命中时给出对应分类", () => {
    const result = matchSensitiveWords("周六团建，报名请看详情", [
      { word: "团建", category: "traffic" },
    ]);

    expect(result.hits).toContain("团建");
    expect(result.categories).toContain("traffic");
  });

  it("不传额外词时行为与从前一致（静态表照常工作）", () => {
    const withExtra = matchSensitiveWords("今晚来一局百家乐", []);
    expect(withExtra.categories).toContain("gamble");
  });

  it("额外词不命中时不影响静态表的判定", () => {
    const result = matchSensitiveWords("周六下午三点滨江公园羽毛球", [
      { word: "不存在这个词", category: "other" },
    ]);

    expect(result.hits).toEqual([]);
  });

  it("额外词与静态词同时命中时**都**出现在结果里", () => {
    const result = matchSensitiveWords("今晚来一局百家乐顺便带设备", [
      { word: "带设备", category: "other" },
    ]);

    expect(result.hits).toContain("百家乐");
    expect(result.hits).toContain("带设备");
  });
});

describe("SensitiveWordLibraryService —— 读启用中的词 + 主动失效", () => {
  function makeLibrary(findMany: jest.Mock) {
    const prisma = {
      sensitiveWord: { findMany },
    } as unknown as PrismaService;
    return new SensitiveWordLibraryService(prisma);
  }

  it("只取 enabled 的词", async () => {
    const findMany = jest.fn().mockResolvedValue([
      { word: "代练", category: "gamble" },
      { word: "私域", category: "traffic" },
    ]);
    const library = makeLibrary(findMany);

    const words = await library.getEnabledWords();

    expect(findMany).toHaveBeenCalledWith({
      where: { enabled: true },
      select: { word: true, category: true },
    });
    expect(words).toEqual([
      { word: "代练", category: "gamble" },
      { word: "私域", category: "traffic" },
    ]);
  });

  it("第二次读走缓存，不再查库", async () => {
    const findMany = jest
      .fn()
      .mockResolvedValue([{ word: "代练", category: "gamble" }]);
    const library = makeLibrary(findMany);

    await library.getEnabledWords();
    await library.getEnabledWords();

    expect(findMany).toHaveBeenCalledTimes(1);
  });

  it("invalidate() 之后重新查库（停用要立刻生效）", async () => {
    const findMany = jest
      .fn()
      .mockResolvedValueOnce([{ word: "代练", category: "gamble" }])
      .mockResolvedValueOnce([]);
    const library = makeLibrary(findMany);

    await library.getEnabledWords();
    library.invalidate();
    const after = await library.getEnabledWords();

    expect(findMany).toHaveBeenCalledTimes(2);
    expect(after).toEqual([]);
  });

  it("读失败时**抛出去** —— 由调用方决定怎么降级（不静默放行）", async () => {
    const findMany = jest.fn().mockRejectedValue(new Error("db down"));
    const library = makeLibrary(findMany);

    await expect(library.getEnabledWords()).rejects.toThrow("db down");
  });
});

describe("ModerationService —— 词库参与判定", () => {
  function makeService(wordLibrary: { getEnabledWords: jest.Mock }) {
    const ai = { post: jest.fn() };
    const storage = { getObjectBytes: jest.fn() };
    const service = new ModerationService(
      ai as unknown as AiServiceClient,
      storage as unknown as StorageService,
      wordLibrary as unknown as SensitiveWordLibraryService,
    );
    return { service, ai };
  }

  it("库里的词能拦住发局（**以前是死控件**）", async () => {
    const wordLibrary = {
      getEnabledWords: jest
        .fn()
        .mockResolvedValue([{ word: "代练", category: "gamble" }]),
    };
    const { service, ai } = makeService(wordLibrary);

    const result = await service.checkText({
      title: "周末代练局",
      description: "",
    });

    expect(result.passed).toBe(false);
    expect(result.hits).toContain("代练");
    expect(result.categories).toContain("gamble");
    // 规则层命中就短路，不调 AI
    expect(ai.post).not.toHaveBeenCalled();
  });

  it("停用的词不在库里 → 不再拦截", async () => {
    // 停用后 `enabled = false` → 词库查询不会返回它
    const wordLibrary = { getEnabledWords: jest.fn().mockResolvedValue([]) };
    const { service, ai } = makeService(wordLibrary);
    ai.post.mockResolvedValue({
      verdict: "pass",
      categories: [],
      reasons: [],
      available: true,
    });

    const result = await service.checkText({
      title: "周末代练局",
      description: "",
    });

    expect(result.passed).toBe(true);
    expect(result.hits).toEqual([]);
  });

  it("词库读取失败时**静态词仍能拦住**（保底那层永远在）", async () => {
    const wordLibrary = {
      getEnabledWords: jest.fn().mockRejectedValue(new Error("db down")),
    };
    const { service } = makeService(wordLibrary);

    const result = await service.checkText({
      title: "今晚来一局百家乐",
      description: "",
    });

    expect(result.passed).toBe(false);
    expect(result.categories).toContain("gamble");
    // ⚠️ 「没查出来」不等于「查过了没问题」—— 要标记降级
    expect(result.degraded).toBe(true);
  });

  it("词库读取失败且静态词没命中时：放行但标记降级", async () => {
    const wordLibrary = {
      getEnabledWords: jest.fn().mockRejectedValue(new Error("db down")),
    };
    const { service, ai } = makeService(wordLibrary);
    ai.post.mockRejectedValue(new Error("ai down"));

    const result = await service.checkText({
      title: "周六下午三点滨江公园羽毛球",
      description: "新手友好",
    });

    expect(result.passed).toBe(true);
    expect(result.degraded).toBe(true);
  });

  it("词库读取成功时**不**标记降级", async () => {
    const wordLibrary = { getEnabledWords: jest.fn().mockResolvedValue([]) };
    const { service, ai } = makeService(wordLibrary);
    ai.post.mockResolvedValue({
      verdict: "pass",
      categories: [],
      reasons: [],
      available: true,
    });

    const result = await service.checkText({
      title: "周六下午三点滨江公园羽毛球",
      description: "新手友好",
    });

    expect(result.passed).toBe(true);
    expect(result.degraded).toBe(false);
  });
});
