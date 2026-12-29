import {
  coverKeyFor,
  extensionOfContentType,
  parseManifest,
  planCoverAssignments,
  SEED_COVER_KEY_PREFIX,
  type SeedCoverAsset,
} from "../prisma/seed-cover-plan";
import { isCoverKey } from "../src/common/constants/cover-keys";

/**
 * 种子封面装配的**纯逻辑**单测（不需要数据库、不需要对象存储）。
 *
 * 覆盖：对象 key 的推导与既有约定的一致性、内容类型 → 扩展名、清单解析的校验、
 * 以及「目标活动不存在 ⇒ 跳过而不是新建」。
 */
describe("种子封面装配（纯逻辑）", () => {
  describe("coverKeyFor", () => {
    it("推出来的 key 满足既有的封面 key 约定", () => {
      const key = coverKeyFor("00000000-0000-4000-8000-000000000001", "png");
      expect(isCoverKey(key)).toBe(true);
      expect(key.startsWith(SEED_COVER_KEY_PREFIX)).toBe(true);
      expect(key.endsWith(".png")).toBe(true);
    });

    it("同一活动 id 推出来的 key 恒定（重跑覆盖同一个对象）", () => {
      const activityId = "00000000-0000-4000-8000-000000000010";
      expect(coverKeyFor(activityId, "png")).toBe(
        coverKeyFor(activityId, "png"),
      );
    });

    it("不同活动 id 推出来的 key 不同（不会互相覆盖）", () => {
      expect(
        coverKeyFor("00000000-0000-4000-8000-000000000001", "png"),
      ).not.toBe(coverKeyFor("00000000-0000-4000-8000-000000000002", "png"));
    });

    it("活动 id 不是 uuid 时当场抛错（而不是写进去一个读侧认不出的 key）", () => {
      expect(() => coverKeyFor("not-a-uuid", "png")).toThrow(/不符合既有约定/);
    });
  });

  describe("extensionOfContentType", () => {
    it("按内容类型给出扩展名", () => {
      expect(extensionOfContentType("image/png")).toBe("png");
      expect(extensionOfContentType("image/jpeg")).toBe("jpg");
      expect(extensionOfContentType("image/webp")).toBe("webp");
    });

    it("不支持的类型当场抛错", () => {
      expect(() => extensionOfContentType("image/svg+xml")).toThrow();
    });
  });

  describe("parseManifest", () => {
    const valid = JSON.stringify({
      version: 1,
      assets: [
        {
          file: "covers/a.png",
          activityId: "00000000-0000-4000-8000-000000000001",
          title: "活动 A",
          category: "SPORTS",
          contentType: "image/png",
        },
      ],
    });

    it("解析合法清单", () => {
      const manifest = parseManifest(valid);
      expect(manifest.assets).toHaveLength(1);
      expect(manifest.assets[0].activityId).toBe(
        "00000000-0000-4000-8000-000000000001",
      );
    });

    it("不是合法 JSON 时抛错", () => {
      expect(() => parseManifest("{ 不是 json")).toThrow(/JSON/);
    });

    it("assets 为空时抛错", () => {
      expect(() =>
        parseManifest(JSON.stringify({ version: 1, assets: [] })),
      ).toThrow(/没有 assets/);
    });

    it("条目缺字段时抛错", () => {
      expect(() =>
        parseManifest(
          JSON.stringify({ version: 1, assets: [{ file: "covers/a.png" }] }),
        ),
      ).toThrow(/缺字段/);
    });

    it("内容类型与扩展名不一致时抛错", () => {
      expect(() =>
        parseManifest(
          JSON.stringify({
            version: 1,
            assets: [
              {
                file: "covers/a.jpg",
                activityId: "00000000-0000-4000-8000-000000000001",
                title: "活动 A",
                category: "SPORTS",
                contentType: "image/png",
              },
            ],
          }),
        ),
      ).toThrow(/扩展名不一致/);
    });
  });

  describe("planCoverAssignments", () => {
    const assets: SeedCoverAsset[] = [
      {
        file: "covers/a.png",
        activityId: "00000000-0000-4000-8000-000000000001",
        title: "活动 A",
        category: "SPORTS",
        contentType: "image/png",
      },
      {
        file: "covers/b.png",
        activityId: "00000000-0000-4000-8000-000000000002",
        title: "活动 B",
        category: "FOOD",
        contentType: "image/png",
      },
    ];

    it("库里存在的活动被装配，并推导出对象 key", () => {
      const plan = planCoverAssignments(
        assets,
        new Set(["00000000-0000-4000-8000-000000000001"]),
      );
      expect(plan.assignments).toHaveLength(1);
      expect(plan.assignments[0].activityId).toBe(
        "00000000-0000-4000-8000-000000000001",
      );
      expect(isCoverKey(plan.assignments[0].coverKey)).toBe(true);
      expect(plan.skipped).toHaveLength(1);
    });

    it("库里没有的活动被跳过（不新建活动、也不删行）", () => {
      const plan = planCoverAssignments(assets, new Set());
      expect(plan.assignments).toHaveLength(0);
      expect(plan.skipped).toHaveLength(2);
      expect(plan.skipped[0].reason).toMatch(/跳过/);
    });

    it("同一批输入两次得到完全一样的计划（幂等）", () => {
      const ids = new Set(["00000000-0000-4000-8000-000000000001"]);
      expect(planCoverAssignments(assets, ids)).toEqual(
        planCoverAssignments(assets, ids),
      );
    });
  });
});
