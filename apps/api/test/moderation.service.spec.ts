import { AiServiceClient } from "../src/common/ai/ai-service.client";
import {
  ModerationService,
  detectImageType,
} from "../src/modules/moderation/moderation.service";
import { matchSensitiveWords } from "../src/modules/moderation/sensitive-words";
import { StorageService } from "../src/modules/storage/storage.service";
import { SensitiveWordLibraryService } from "../src/modules/moderation/sensitive-word-library.service";

/**
 * 合规判定的单测。
 *
 * 覆盖两层规则（design.md D2）：
 * 1. **规则层**：本地字符串匹配，命中即拒 —— **AI 挂了也拦得住**；
 * 2. **语义层**：AI 服务的判定；不可用时**放行并记录降级**。
 *
 * 误伤是这一层最需要防的事 —— 直接拦「微信」会把
 * 「活动结束后在微信群里通知集合」这种正常描述一起拦掉。
 */
describe("规则层：敏感词与联系方式形态", () => {
  it("微信号形态应命中引流", () => {
    const result = matchSensitiveWords("周六羽毛球局，加微信 abc12345 报名");

    expect(result.categories).toContain("traffic");
    expect(result.hits.length).toBeGreaterThan(0);
  });

  it("手机号应命中引流", () => {
    const result = matchSensitiveWords("详情咨询 13800138000");

    expect(result.categories).toContain("traffic");
    expect(result.hits).toContain("手机号");
  });

  it("邮箱与网址应命中引流", () => {
    expect(matchSensitiveWords("联系 a@b.com").categories).toContain("traffic");
    expect(matchSensitiveWords("见 https://example.com").categories).toContain(
      "traffic",
    );
  });

  it("赌博等硬命中词应命中对应分类", () => {
    const result = matchSensitiveWords("今晚来一局百家乐");

    expect(result.categories).toContain("gamble");
  });

  it("正常文案不应命中", () => {
    const result = matchSensitiveWords(
      "周六下午三点滨江公园羽毛球，新手友好，自带球拍",
    );

    expect(result.hits).toEqual([]);
    expect(result.categories).toEqual([]);
  });

  it("「在微信群里通知集合」这种正常用法不应命中", () => {
    // 拦了它，用户就发不出正常活动 —— 误伤率过高会让功能没人敢用
    const result = matchSensitiveWords("活动结束后在微信群里通知集合");

    expect(result.hits).toEqual([]);
  });

  it("「扫码签到」不应命中（不是引流）", () => {
    const result = matchSensitiveWords("现场扫码签到");

    expect(result.hits).toEqual([]);
  });

  it("「扫码进群」应命中（是引流）", () => {
    const result = matchSensitiveWords("扫码进群领装备");

    expect(result.categories).toContain("traffic");
  });

  it("「私信我」应命中", () => {
    const result = matchSensitiveWords("想来的私信我");

    expect(result.categories).toContain("traffic");
  });

  it("空文本不应命中", () => {
    expect(matchSensitiveWords("").hits).toEqual([]);
  });
});

describe("规则层：真实文件类型（magic bytes）", () => {
  const png = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0,
  ]);
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
  const webp = Buffer.from([
    0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50,
  ]);

  it("应认出 jpg / png / webp", () => {
    expect(detectImageType(jpeg)).toBe("image/jpeg");
    expect(detectImageType(png)).toBe("image/png");
    expect(detectImageType(webp)).toBe("image/webp");
  });

  it("认不出来的应返回 null（不能当成合法格式放过）", () => {
    expect(detectImageType(Buffer.from("<?php echo 'hi'; ?>"))).toBeNull();
  });
});

describe("ModerationService", () => {
  const ai = { post: jest.fn() };
  const storage = { getObjectBytes: jest.fn() };
  /** 词库读取（默认成功且为空） */
  const wordLibrary = { getEnabledWords: jest.fn() };
  let service: ModerationService;

  beforeEach(() => {
    jest.resetAllMocks();
    wordLibrary.getEnabledWords.mockResolvedValue([]);
    service = new ModerationService(
      ai as unknown as AiServiceClient,
      storage as unknown as StorageService,
      wordLibrary as unknown as SensitiveWordLibraryService,
    );
  });

  describe("文本判定", () => {
    it("规则层命中时应短路，不调 AI", async () => {
      const result = await service.checkText({
        title: "羽毛球局",
        description: "加微信 abc12345",
      });

      expect(result.passed).toBe(false);
      expect(result.categories).toContain("traffic");
      // 规则层已经拒了，没必要再花钱调模型
      expect(ai.post as jest.Mock).not.toHaveBeenCalled();
    });

    it("标题里带引流信息也应命中（标题与描述同样受检）", async () => {
      const result = await service.checkText({
        title: "羽毛球局 加微信 abc12345",
        description: "正常的活动描述",
      });

      expect(result.passed).toBe(false);
      expect(result.categories).toContain("traffic");
    });

    it("规则层未命中时交给语义层判定", async () => {
      (ai.post as jest.Mock).mockResolvedValue({
        verdict: "reject",
        categories: ["gamble"],
        reasons: ["描述里在招赌"],
        available: true,
      });

      const result = await service.checkText({
        title: "周六局",
        description: "来玩点有意思的",
      });

      expect(result.passed).toBe(false);
      expect(result.categories).toEqual(["gamble"]);
      expect(result.degraded).toBe(false);
    });

    it("语义层不可用时应放行并标记降级", async () => {
      (ai.post as jest.Mock).mockRejectedValue(new Error("ai-service 不可用"));

      const result = await service.checkText({
        title: "周六局",
        description: "正常文案",
      });

      expect(result.passed).toBe(true);
      expect(result.degraded).toBe(true);
    });

    it("语义层说「不可用」时也应放行并标记降级", async () => {
      (ai.post as jest.Mock).mockResolvedValue({
        verdict: "pass",
        categories: [],
        reasons: [],
        available: false,
      });

      const result = await service.checkText({
        title: "周六局",
        description: "正常文案",
      });

      expect(result.passed).toBe(true);
      expect(result.degraded).toBe(true);
    });

    it("响应形状对不上时按降级处理，不猜", async () => {
      (ai.post as jest.Mock).mockResolvedValue({ 随便: "什么" });

      const result = await service.checkText({
        title: "周六局",
        description: "正常文案",
      });

      expect(result.passed).toBe(true);
      expect(result.degraded).toBe(true);
    });
  });

  describe("封面图判定", () => {
    const pngBytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0,
    ]);
    const coverKey =
      "activities/2026/11/11111111-1111-4111-8111-111111111111.png";

    it("视觉判定判违规时应拒绝", async () => {
      (storage.getObjectBytes as jest.Mock).mockResolvedValue(pngBytes);
      (ai.post as jest.Mock).mockResolvedValue({
        verdict: "reject",
        categories: ["traffic"],
        reasons: ["图片中有二维码"],
        available: true,
      });

      const result = await service.checkCoverImage(coverKey, "周六羽毛球局");

      expect(result.passed).toBe(false);
      expect(result.hits).toEqual(["图片中有二维码"]);
    });

    it("文件真实类型与 key 声称的不一致时应拒绝（不调 AI）", async () => {
      // 客户端把违规内容改名成 .png 直传 —— 靠扩展名判断等于没判
      (storage.getObjectBytes as jest.Mock).mockResolvedValue(
        Buffer.from("<?php echo 'x'; ?>"),
      );

      const result = await service.checkCoverImage(coverKey, "周六羽毛球局");

      expect(result.passed).toBe(false);
      expect(ai.post as jest.Mock).not.toHaveBeenCalled();
    });

    it("文件读不到时应放行并标记降级", async () => {
      (storage.getObjectBytes as jest.Mock).mockRejectedValue(
        new Error("对象不存在"),
      );

      const result = await service.checkCoverImage(coverKey);

      expect(result.passed).toBe(true);
      expect(result.degraded).toBe(true);
    });

    it("视觉判定不可用时应放行并标记降级", async () => {
      (storage.getObjectBytes as jest.Mock).mockResolvedValue(pngBytes);
      (ai.post as jest.Mock).mockRejectedValue(new Error("模型不可用"));

      const result = await service.checkCoverImage(coverKey);

      expect(result.passed).toBe(true);
      expect(result.degraded).toBe(true);
    });

    it("合规时应通过", async () => {
      (storage.getObjectBytes as jest.Mock).mockResolvedValue(pngBytes);
      (ai.post as jest.Mock).mockResolvedValue({
        verdict: "pass",
        categories: [],
        reasons: [],
        available: true,
      });

      const result = await service.checkCoverImage(coverKey);

      expect(result.passed).toBe(true);
      expect(result.degraded).toBe(false);
    });
  });
});
