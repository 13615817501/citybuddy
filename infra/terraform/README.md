# Terraform

生产环境基础设施（IaC）。

## 目录

```
infra/terraform/
├─ environments/
│  ├─ dev/
│  └─ prod/
└─ modules/
   ├─ rds/
   ├─ redis/
   └─ object-storage/
```

## 约定

- 环境之间用独立 state 文件（远端 backend + key 按环境区分）。
- 所有资源打 `Environment` 与 `Project` 标签。
- 数据库**不建公网入口**，只允许应用子网访问。
- 密钥走 Secrets Manager / KMS，**不进 tfvars**（tfvars 只放非敏感值，且不入库）。
- 变更走 PR：`plan` 输出贴进 PR 评论，人工审核后 `apply`。

## 常用命令

```bash
cd infra/terraform/environments/dev
terraform init
terraform plan -out=tfplan
terraform show tfplan
terraform apply tfplan
```
