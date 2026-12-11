# 2026-12-10：Personal-E 独立 Forgejo CI 迁移登记

- **变更范围**：新增 `.forgejo/workflows/ci.yml`（`personal-e-joker-ads-ci`），运行于 **Personal-E** 的 `joker-ads` 隔离环境并复用预装 Node 20 / JDK 17 / Android SDK 35 / Gradle 8.11.1；`.github/workflows/verify.yml` 收窄为仅保留 `workflow_dispatch` 手动应急入口。
- **定位（Artifact-only）**：`joker-ads` 在 **Personal-E** 上为 `Artifact-only`（仅运行构建与制品校验，不部署宿主机常驻服务或守护进程）。推送 `main` 或手动触发 `workflow_dispatch` 时，会将前端归档 `joker-ads-web-<sha>.tar.gz` 与 Android APK 归档 `joker-ads-android-<sha>.tar.gz`（含对应 `.sha256`）上传至 Forgejo Generic Package Registry 并完成回下 `sha256sum` 核验。
- **公网发布不变**：`.github/workflows/deploy-production.yml` 继续通过 `ubuntu-latest` 执行公网 VPS `AllenWebAds-001` 发布与公开回执核验。
