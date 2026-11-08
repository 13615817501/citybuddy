# 配置与文档同步

> 一条约定：**改配置的同时，改描述它的文档。** 同一个提交里完成。

## 为什么单独立一条约定

配置与文档脱节是**最难被自动发现的缺陷**：

```
代码能跑 · 测试能过 · CI 全绿 · 规格校验通过
   └── 只有真正照文档操作的人才会踩
```

而这恰恰是**面试官会做的事**：clone 你的仓库，照 README 从零跑一遍。
文档和实际配置不一致，等于告诉他「这个项目的工程纪律有问题」。

**一次真实案例**（2026-11）：`docker-compose.yml` 的对象存储已经换成 MinIO 镜像代理源，
但 `infra/docker/README.md` 和 `.env.example` 仍写着 `rclone serve s3`。
代码、测试、CI 全绿，没有任何一处报错 —— 只有人去读文档才会发现。

## 约定

改动下列**部署配置**时，必须在**同一个提交**里同步更新**描述它的文档**：

| 配置                                           | 对应文档                                               |
| ---------------------------------------------- | ------------------------------------------------------ |
| `docker-compose.yml` 的服务 / 镜像 / 端口 / 卷 | `docs/runbooks/local-dev.md`、`infra/docker/README.md` |
| `.env.example` 的变量                          | `docs/runbooks/local-dev.md`                           |
| `apps/*/Dockerfile`                            | `infra/docker/README.md`                               |
| `.github/workflows/ci.yml` 的检查项            | `docs/runbooks/local-dev.md`                           |
| Prisma schema / 迁移                           | `openspec/specs/**`、`docs/api/README.md`              |
| AI 服务接口（路由 / prompt 名称）              | `apps/ai-service/README.md`、`docs/api/README.md`      |
| 设计稿来源                                     | `docs/design/README.md`                                |

## 怎么做

改配置时，在同一个提交里完成三件事：

```
1. 改配置本身
2. grep 旧值，确认文档里的描述已同步
   grep -rn "<旧关键词>" docs/ .env.example infra/ apps/*/README.md
3. 提交信息里写清「配置改了什么 + 文档同步更新」
```

## 例外

- 该配置**尚未在任何文档中被描述** → 不需要同步
- 文档写的是「**为什么这么选**」而非具体值 → 同步的是**理由**，不是值
  （例：`design.md` 里记录「为什么用 pgvector 而不是 Milvus」—— 换实现时改的是那段理由，镜像 tag 那行不用动）

## 提交信息写法

```
chore(infra): 对象存储换用 MinIO 镜像代理源

官方镜像仓库授权受限，匿名拉取返回 denied，改用第三方代理源。
同步更新 infra/docker/README.md 与 .env.example 中的镜像与凭证说明。
```

**「同步更新 xx 文档」写进提交信息**，让 review 的人一眼知道文档也被照顾到了。
