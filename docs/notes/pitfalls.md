# 踩坑记录（pitfalls）

> **用法**：做一条记一条，**当场写**。事后回忆补的会像编的，只有即时的记录才有价值。
>
> **格式**（每条四段）：
>
> ```
> ### <日期> · <一句话标题>
> **现象**：看到了什么
> **原因**：真正的机制是什么
> **如何定位**：靠什么发现的（这一段最值钱 —— 它证明你会排查而不是猜）
> **如何修复**：改了什么，以及有没有更根本的修法
> ```
>
> 这份文件最终会成为 README「这个项目里，我搞错了什么」一节的素材。

---

### 2026-11-06 · 边界守卫把 `.env.example` 当成密钥文件拦下

**现象**：想修改 `.env.example` 里的对象存储配置，PreToolUse 钩子直接阻断，报「禁止写入 .env —— 密钥文件禁止写入」。

**原因**：守卫的正则是 `/(^|[\\/])\.env(\.|$)/`，它匹配的是「`.env` 开头」而不是「文件名恰好是 `.env`」。`.env.example` 因此被误伤。

**如何定位**：钩子把命中路径和原因都打了出来，看到路径是 `.env.example` 而不是 `.env`，立刻意识到是规则过宽而非环境变量真被写入。

**如何修复**：给规则加 `allow` 白名单 —— `/(^|[\\/])\.env.*\.(example|template|sample)$/`。**根本修法**：这类"路径级安全规则"应该区分**精确文件名**与**前缀匹配**，前者用 `===` 判断，后者才用正则。

---

### 2026-11-06 · 守卫解析失败时静默放行（fail-open）

**现象**：用 PowerShell 管道喂 JSON 给守卫脚本，`Write .env` 竟然**没有被拦截**，而同样的 payload 用 bash 喂就会被拦。

**原因**：PowerShell 5.1 把字符串管道给原生命令时的编码处理与 bash 不同，脚本的 `JSON.parse` 抛异常 → 被 `catch` 吞掉 → `process.exit(0)`（放行）。**一个安全守卫在解析失败时选择了放行。**

**如何定位**：同一份 payload 在 bash 下拦截、PowerShell 下不拦截，差异只可能来自输入编码或异常路径；于是去读守卫的 `catch` 分支，确认了 `exit 0`。

**如何修复**：解析失败改为 `exit 2` 并在 stderr 说明原因 —— **安全类守卫必须 fail-closed**（无法判断时宁可拦住）。同时把 `.env` 的 allow 白名单补上，避免"改成 fail-closed 后正常编辑也被拦"。

**教训**：任何"校验/守卫"逻辑的默认分支都要显式决定是 fail-open 还是 fail-closed，并且这个决定要写进注释。

---

### 2026-11-06 · YAML 里行首的 `**` 被当成 alias 语法

**现象**：写 `openspec/config.yaml` 时，OpenSpec CLI 报 `Warning: could not parse config.yaml (Unexpected scalar at node end at line 40, column 24); ignoring it.` —— 配置被**静默忽略**，而文件看起来完全正常。

**原因**：YAML 里 `*` 是 alias（锚点引用）的起始符。规则列表里的 `- **Out of Scope**，明确...` 以 `*` 开头，被解析器当成 alias 节点。

**如何定位**：报错给了行号列号 → 读第 40 行 → 发现该行以 `- **` 开头，而其它能解析的行不以 `*` 开头。

**如何修复**：所有这类字符串用双引号包起来。

**教训**：YAML 的隐式类型（`*` `&` `#` `@` `!` `|` `>`）在"看起来是普通文本"时会静默出错 —— **写配置类文件，含特殊字符的字符串一律显式加引号**。

---

### 2026-11-06 · OpenSpec 的 MODIFIED 必须完整重述原 Requirement

**现象**：为 `enrollment` 写规格增量时，把「报名成功后生成入场暗号」直接改写成「报名成功后展示团长联系方式」，放在 `## MODIFIED Requirements` 下，`openspec validate` 报 `not found`；改成 ADDED 后又报 `omits scenario(s) the current spec still has`。

**原因**：MODIFIED 的语义是**整块替换** —— 标题必须与现有规格逐字一致，且原有场景必须全部保留（否则归档时会丢失内容）。而"暗号 → 联系方式"是**语义替换 + 语义删除**，正确写法是 `REMOVED`（带 Reason 与 Migration）+ `ADDED`（新 Requirement）。

**如何定位**：错误信息里明确列出了"当前规格还有哪些场景没被带上"，反查现有规格即可确认是"整块替换"而非"增量追加"。

**如何修复**：拆成 `## REMOVED Requirements`（保留原文 + **Reason** + **Migration**）+ `## ADDED Requirements`（新条目）。

**教训**：理解 delta 语义的关键 —— **MODIFIED = 整块替换，ADDED = 追加，REMOVED = 带理由删除**。写之前先确认是"改内容"还是"换语义"。

---

### 2026-11-06 · 第三方镜像拉不到时，先分清"网络问题"和"授权问题"

**现象**：`minio/minio:latest` 拉取失败，报 `denied: requested access to the resource is denied / unauthorized: authentication required`。一度以为是本地网络/镜像加速器的问题。

**原因**：报错是**结构化的鉴权拒绝**，不是超时或 EOF —— 说明镜像可达，只是**仓库需要授权**。加速器（daocloud / 1ms.run 等）代理的是同一个上游，因此继承同样的限制。

**如何定位**：用 `docker manifest inspect` 逐个试，并**对比错误类型**：`denied/unauthorized`（权限）vs `EOF/timeout`（网络）。中途还遇到过一次全部候选都报 EOF —— 那次是真网络抖动，重试即可恢复；**如果不做这个区分，很容易把网络抖动误判成"全部不可用"**。

**如何修复**：换用 `pgsty/minio:RELEASE.2026-02-14T12-00-00Z`（官方发行版的镜像代理）。

**教训**：镜像拉取失败要**先分类型**再下结论 —— 权限问题重试无用，网络问题重试有用。两者混为一谈会浪费大量时间。

---

## 待补充

（以下条目在实现过程中按发生顺序追加）
