# 2026-12-10：Personal-E 独立 Forgejo CI 迁移登记

- **变更范围**：新增 `.forgejo/workflows/ci.yml`（`personal-e-joker-ads-ci`），运行于 **Personal-E** 的 `joker-ads` 隔离环境并复用预装 Node 20 / JDK 17 / Android SDK 35 / Gradle 8.11.1；`.github/workflows/verify.yml` 收窄为仅保留 `workflow_dispatch` 手动应急入口。
- **公网发布不变**：`.github/workflows/deploy-production.yml` 继续通过 `ubuntu-latest` 执行公网 VPS 发布与公开回执核验。
