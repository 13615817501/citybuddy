# AI 微服务镜像（FastAPI + uvicorn）
#
# ⚠️ **构建上下文是仓库根**，不是 `apps/ai-service`：
#     docker build -f apps/ai-service/Dockerfile -t citybuddy/ai-service:local .
#   与另外三个镜像保持一致，这样才能吃到根 `.dockerignore`
#   （否则 `.venv` 会被整个塞进上下文）。旧版 Dockerfile 的 `COPY pyproject.toml ./`
#   假设 context 是 apps/ai-service，而 README 写的是 `.` —— 两边不一致，照文档抄必挂。
#
# ⚠️ **端口是 8765**，与全仓事实源一致（`.env.example` 的 `AI_SERVICE_URL`、`pnpm dev:ai`）。
#   旧版写的 8000 会导致 api 连不上 AI 服务 —— 而那是**静默降级**：接口照样 200，
#   只是意图走规则版、稠密通道缺席、理由回退文案，界面上看不出异常。
FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1

# Python 依赖源同样做成**构建参数**，理由与 Node 侧的 NPM_REGISTRY 完全相同：
# 本机容器内到 pypi.org 与清华源都不可达（实测 Connection reset），阿里云镜像可达；
# 而 CI 的 GitHub runner 到 pypi.org 最快最稳。默认给 pypi.org，本地覆盖。
#   · `PIP_INDEX_URL` —— 下面 `pip install uv` 那步读它；
#   · `UV_DEFAULT_INDEX` —— `uv sync` 读它。两个都要设，它们是两套工具。
ARG PIP_INDEX_URL=https://pypi.org/simple
ENV PIP_INDEX_URL=${PIP_INDEX_URL} \
    UV_DEFAULT_INDEX=${PIP_INDEX_URL}

WORKDIR /srv

RUN pip install --no-cache-dir uv

# 非 root 运行（规格要求「不以特权身份运行」）—— python:slim 默认只有 root。
RUN groupadd -r app && useradd -r -g app -d /srv app

# 先只拷依赖清单，让这一层能缓存：改业务代码不会重装依赖。
# ⚠️ 路径带 `apps/ai-service/` 前缀 —— 因为构建上下文是**仓库根**。
COPY apps/ai-service/pyproject.toml apps/ai-service/uv.lock ./

# ⚠️ **不能直接 `uv sync --frozen`**（2026-12-13 实测）：`uv.lock` 里为每个 wheel 记录了
# `files.pythonhosted.org` 的**绝对 URL**，`--frozen` 会照着那些 URL 下载 ——
# 配了镜像源也只管到「解析版本」，管不到「从哪下文件」，于是仍然
# `Failed to fetch: https://files.pythonhosted.org/packages/…/opentelemetry_api-…whl`
# （`tls handshake eof`）。
#
# 改成两步：**从 lock 导出钉死版本的 requirements**（保住可复现性），
# 再按配置的 index 安装（文件从可达的镜像源下）。版本仍是 lock 里那一套，
# 所以「测的版本 == 发的版本」这个性质没有丢。
RUN uv export --frozen --no-dev --no-emit-project -o /tmp/requirements.txt \
 && uv pip install --system --no-cache -r /tmp/requirements.txt

COPY apps/ai-service/app ./app

RUN chown -R app:app /srv
USER app

EXPOSE 8765

# 镜像自带健康检查 —— compose 的 `depends_on: service_healthy` 与 `docker compose ps`
# 都靠它给出「真的就绪了」而不是「进程起来了」。slim 镜像里没有 curl/wget，用 python 自带库。
HEALTHCHECK --interval=10s --timeout=5s --start-period=20s --retries=5 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8765/health', timeout=4).status == 200 else 1)"

# `--system` 安装，uvicorn 在 /usr/local/bin 里，PATH 直接能找到。
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8765"]
