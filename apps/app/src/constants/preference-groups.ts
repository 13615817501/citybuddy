/**
 * C01 偏好标签的**分组**与**映射**。
 *
 * ⚠️ **映射表不在这儿** —— 它在 `@citybuddy/shared` 的 `C01_PREFERENCE_TAG_MAP`
 * （13 个设计稿细分标签 → 8 个活动类别），是跨端唯一事实源。
 * 本文件只做两件前端自己的事：
 *   ① **分组**：设计稿把 13 个标签摆成三组（运动活力 / 探店体验 / 时间与准则），
 *      「哪个标签归哪组」是**排版**问题，所以按**类目**推导 ——
 *      这样 shared 里加了新标签，前端自动就出现，**不用两处一起改**；
 *   ② **提交时只提交类目值**：细分标签 → 类目（去重）。
 *
 * **为什么分组按类目推导而不是写死标签清单**：写死清单 = 两份标签表，
 * shared 一改就漂（`0006c` 的「别把报名数写成报名条数」是同一类教训）。
 */
import {
  C01_NON_CATEGORY_TAGS,
  C01_PREFERENCE_TAG_MAP,
  isPreferenceSubTag,
} from "@citybuddy/shared";
import type { PreferenceSubTag, PreferenceTag } from "@citybuddy/shared";
import type { IconName } from "./icons";

/** 一个偏好标签选项（渲染用）。 */
export interface PreferenceTagOption {
  /** 设计稿上的文案（也是 shared 映射表里的键） */
  label: PreferenceSubTag;
  /** 该标签映射到的活动类目；「时间与准则」那组为空数组 */
  categories: readonly PreferenceTag[];
  /** 是不是「时间与准则」类（**不落画像**，只留在本地） */
  nonCategory: boolean;
}

/** 一个分组（渲染用）。 */
export interface PreferenceGroup {
  key: string;
  title: string;
  icon: IconName;
  options: PreferenceTagOption[];
}

/** 分组定义 —— 只写「这一组收纳哪些类目」，不写标签清单。 */
const GROUP_DEFS = [
  {
    key: "sports",
    title: "运动活力",
    icon: "shuttlecock",
    categories: ["sports", "outdoor", "walking"] as const,
  },
  {
    key: "leisure",
    title: "探店体验",
    icon: "cafe",
    categories: ["food", "boardgame", "culture", "study", "music"] as const,
  },
  {
    key: "rules",
    title: "时间与准则",
    icon: "schedule",
    categories: [] as const,
    /** 这一组的标签不是类目，直接来自 shared 的非类别清单 */
    nonCategory: true,
  },
] as const;

/**
 * 构建三个分组。
 *
 * **一个标签只进第一个命中的组** —— 「徒步骑行」同时是 `outdoor` 与 `walking`，
 * 按类目推导时不能让它在两个组里各出现一次。
 */
export function buildPreferenceGroups(): PreferenceGroup[] {
  const assigned = new Set<string>();

  return GROUP_DEFS.map((def) => {
    const options: PreferenceTagOption[] = [];

    if ("nonCategory" in def && def.nonCategory) {
      for (const label of C01_NON_CATEGORY_TAGS) {
        options.push({ label, categories: [], nonCategory: true });
        assigned.add(label);
      }
    } else {
      for (const [label, categories] of Object.entries(
        C01_PREFERENCE_TAG_MAP,
      )) {
        if (assigned.has(label)) continue;
        const hit = categories.some((category) =>
          (def.categories as readonly PreferenceTag[]).includes(category),
        );
        if (!hit) continue;
        options.push({
          label: label as PreferenceSubTag,
          categories,
          nonCategory: false,
        });
        assigned.add(label);
      }
    }

    return { key: def.key, title: def.title, icon: def.icon, options };
  });
}

/** 全部分组里的标签（扁平）—— 用来核对「13 个一个不落」。 */
export function allTagLabels(groups: PreferenceGroup[]): string[] {
  return groups.flatMap((group) => group.options.map((option) => option.label));
}

/**
 * 细分标签 → **类目值**（提交给后端的就是它）。
 *
 * ⚠️ **「时间与准则」那 4 个标签不产出任何类目** ——
 * 它们描述的是时间偏好、费用方式与新手门槛，装进 `PreferenceTag`（活动类别维度）
 * 会污染画像语义（shared 的注释里就是这么写的）。
 */
export function toPreferenceTags(labels: readonly string[]): PreferenceTag[] {
  const result: PreferenceTag[] = [];
  for (const label of labels) {
    const categories =
      C01_PREFERENCE_TAG_MAP[label as keyof typeof C01_PREFERENCE_TAG_MAP];
    if (!categories) continue;
    for (const category of categories) {
      if (!result.includes(category)) result.push(category);
    }
  }
  return result;
}

/** 把勾选项拆成「类目标签」与「非类别标签」两组。 */
export function splitLabels(labels: readonly string[]): {
  categoryLabels: string[];
  nonCategoryLabels: string[];
} {
  const categoryLabels: string[] = [];
  const nonCategoryLabels: string[] = [];
  for (const label of labels) {
    const isCategory = label in C01_PREFERENCE_TAG_MAP;
    if (isCategory) categoryLabels.push(label);
    else nonCategoryLabels.push(label);
  }
  return { categoryLabels, nonCategoryLabels };
}

/**
 * 类目值 → 细分标签（回填用：账号里存的是类目，界面要显示细分标签）。
 *
 * 一个类目可能对应多个细分标签（「sports」→ 羽毛球搭子 / 网球双打 / 夜跑小队 / 极限飞盘），
 * 所以这里返回**全部**命中项 —— 界面上把它们都标成选中。
 */
export function toTagLabels(
  categoryTags: readonly string[],
): PreferenceSubTag[] {
  const result: PreferenceSubTag[] = [];
  for (const [label, categories] of Object.entries(C01_PREFERENCE_TAG_MAP)) {
    if (categories.some((category) => categoryTags.includes(category))) {
      result.push(label as PreferenceSubTag);
    }
  }
  return result;
}

/**
 * **回填**偏好勾选：**优先细分标签**，它为空时才按类目摊开。
 *
 * ⚠️ **顺序不能反** —— 类目是**可推导**的（由细分标签推），
 * 选择本身不可推导。反过来（用类目反推细分标签）会把「点了 1 个」摊成「4 个都选中」
 * （`0008a-1` 踩过的坑；`0008a-2` 的初始检索词又踩了一次同一个方向的反面）。
 *
 * → **优先 `preferenceSubTags`**（用户真正勾的那几个，1:1）；
 * → 它为空时（老数据 / 冷启动）才按 `preferenceTags` 摊开。
 *
 * ⚠️ 这段以前是写在页面里的（没法单测）→ 抽成纯函数，护栏才落得住。
 */
export function resolveSelectedSubTags(profile: {
  preferenceTags: readonly string[];
  preferenceSubTags: readonly string[];
}): PreferenceSubTag[] {
  if (profile.preferenceSubTags.length > 0) {
    return profile.preferenceSubTags.filter(isPreferenceSubTag);
  }
  return toTagLabels(profile.preferenceTags);
}
