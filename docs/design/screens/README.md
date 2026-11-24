# 设计稿索引（由 scripts/fetch-design-assets.mjs 生成）

> 设计稿是**跨端资产**：C 端（uni-app）与 B 端（Next.js）共用同一套设计系统。
> 设计 token 与规范见 [../design-system.md](../design-system.md)。

| 屏幕                           | 端   | 视口      | 文件                                                                                        | 实现归属                                                                |
| ------------------------------ | ---- | --------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| 微信授权登录与偏好设置         | C 端 | 780×3566  | [html](c-end/01-wechat-auth-preferences.html) · [jpg](c-end/01-wechat-auth-preferences.jpg) | apps/app · 0008a-1-c-base-and-auth（后端 0004a-login-and-account）      |
| B端-活动审核与风控             | B 端 | 2560×2048 | [html](b-end/03-activity-review.html) · [jpg](b-end/03-activity-review.jpg)                 | apps/admin · 0007-admin-console                                         |
| 首页广场                       | C 端 | 780×3334  | [html](c-end/02-plaza.html) · [jpg](c-end/02-plaza.jpg)                                     | apps/app · 0008b-c-detail-and-plaza                                     |
| 个人中心与信用评价             | C 端 | 780×3196  | [html](c-end/06-profile-credit.html) · [jpg](c-end/06-profile-credit.jpg)                   | apps/app · 0008c-c-create-and-profile（后端 0006c-rating-and-credit）   |
| B端-官方种子活动发布           | B 端 | 2560×2252 | [html](b-end/04-official-seed-publish.html) · [png](b-end/04-official-seed-publish.png)     | apps/admin · 0007c-official-activity（后端 0005a-publish-and-status）   |
| B端-用户管理与信用纠偏         | B 端 | 2560×2470 | [html](b-end/05-user-credit-adjust.html) · [jpg](b-end/05-user-credit-adjust.jpg)           | apps/admin · 0007-admin-console                                         |
| AI 智能寻局                    | C 端 | 780×3496  | [html](c-end/03-ai-discovery.html) · [jpg](c-end/03-ai-discovery.jpg)                       | apps/app · 0008a-2-c-discovery（后端 0003-retrieval-pipeline）          |
| 发起活动                       | C 端 | 780×4062  | [html](c-end/04-create-activity.html) · [jpg](c-end/04-create-activity.jpg)                 | apps/app · 0008c-c-create-and-profile（后端 0005a-publish-and-status）  |
| B端-运营数据看板               | B 端 | 2560×2870 | [html](b-end/02-ops-dashboard.html) · [jpg](b-end/02-ops-dashboard.jpg)                     | apps/admin · 0007-admin-console                                         |
| B端-管理后台登录（全新正常版） | B 端 | 2560×2048 | [html](b-end/01-admin-login.html) · [png](b-end/01-admin-login.png)                         | apps/admin · 0007-admin-console                                         |
| 活动详情与报名                 | C 端 | 780×3568  | [html](c-end/05-activity-detail.html) · [jpg](c-end/05-activity-detail.jpg)                 | apps/app · 0008b-c-detail-and-plaza（后端 0006a-enrollment-core）       |
| B端-AI意图检索调试台           | B 端 | 2560×4818 | [html](b-end/06-ai-intent-debug.html) · [png](b-end/06-ai-intent-debug.png)                 | apps/admin · 0010a-ai-debug-console（数据来自 0003-retrieval-pipeline） |

> 重新拉取：`STITCH_API_KEY=<key> node scripts/fetch-design-assets.mjs`
