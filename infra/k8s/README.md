# Kubernetes

生产环境编排。

## 目录

```
infra/k8s/
├─ base/          通用 Deployment / Service / ConfigMap
├─ overlays/
│  ├─ dev/
│  └─ prod/
└─ kustomization.yaml
```

## 约定

- Deployment：`readinessProbe` + `livenessProbe` 必配；`resources.requests` 必填。
- 优雅退出：应用监听 SIGTERM，先停止接新请求再退出（NestJS `enableShutdownHooks`）。
- 配置走 ConfigMap，密钥走 Secret（外部注入，不入仓）。
- 每个镜像 tag 固定到 `git sha`，禁止 `latest`。
- HPA 按 CPU 或 QPS；AI 服务额外关注并发数。

## 探针建议

| 服务 | readiness | liveness |
|---|---|---|
| api | `GET /health` | `GET /health`（带启动宽限 30s） |
| ai-service | `GET /health` | 同上 |
| admin | `GET /` | `GET /` |
