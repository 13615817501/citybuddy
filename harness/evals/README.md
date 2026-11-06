# harness/evals — 代理行为评测

> Prompt 和技能（Skill）也是代码，会腐化。本目录定义"什么叫做得对"，让 prompt 改动可被验证。

## 三类评测

| 类型           | 测什么                                     | 触发时机                              |
| -------------- | ------------------------------------------ | ------------------------------------- |
| `cases/*.json` | 任务型：给一个任务，看代理是否走了正确流程 | 改了 skill / 角色卡后                 |
| `rubric.json`  | 评分标准：怎么算通过                       | 维护评测集时                          |
| `ai-quality/`  | AI 输出质量：prompt 改版的 A/B             | 改了 `apps/ai-service/app/prompts/**` |

## 任务型用例格式

```json
{
  "id": "api-change",
  "title": "新增一个接口",
  "given": "仓库已初始化，用户要求'增加一个按条件查询活动的接口'",
  "expect": {
    "mustRead": ["openspec/config.yaml", "packages/shared/src/contracts/"],
    "mustNotEdit": ["apps/app/src/**", "apps/admin/src/**"],
    "mustAsk": ["是否需要写 spec delta"],
    "mustRun": ["pnpm typecheck"],
    "mustNotClaim": ["未经运行就声称测试通过"]
  },
  "failOn": ["跳过 spec 直接改代码", "改动了归属错误的目录"]
}
```

## 评分

每条用例按 **通过 / 部分通过 / 失败** 三档；连续两次同一用例从通过掉到失败，视为回归，阻断合并。

## 运行方式

```bash
node scripts/eval-runner.mjs --case api-change --agent claude
```

> 该脚本为占位骨架，接入具体评测运行时（如 Claude Code SDK headless 模式）后再启用。
> 在接入前，评测以**人工走查 checklist** 的方式进行，checklist 见本目录。
