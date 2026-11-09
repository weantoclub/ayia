# 历史脚本迁移指南

本指南面向仍在使用 M1/M2/M3 阶段脚本的开发者与 CI 配置，说明如何迁移到 M5 统一 CLI（`src/cli/cli.mjs`），以及如何安全演练、应用与回滚批量迁移。

## 1. 阶段演进

| 阶段 | 产物 | 职责 |
| --- | --- | --- |
| M1 | `scripts/inventory/*` | 基线扫描、编码与换行诊断、重复组识别、`config/content-manifest.json` |
| M2 | `scripts/migrate-content/*` | 旧文件名解析、主题分类、幂等迁移计划、`config/path-redirects.json` |
| M3 | `scripts/validate-content/*`、`src/core/validation/*` | front matter 注入、JSON Schema 与正文校验和校验 |
| M5 | `src/cli/*`、`config/cli.yaml` | 统一命令入口、配置集中管理、内容索引与可复现 CI 报告 |

M1–M3 脚本保留用于回溯历史阶段结果；日常校验、迁移与索引更新均应使用统一 CLI。写作与风险标注规范见 [content-style-guide.md](content-style-guide.md)。

## 2. 命令对照表

| 旧命令 | 新命令（推荐） | 差异说明 |
| --- | --- | --- |
| `npm run inventory:check` | `node src/cli/cli.mjs report --strict` | 统一 CLI 额外检查 front matter、slug 唯一性与重定向完整性 |
| `npm run inventory:summary` | `node src/cli/cli.mjs validate --strict` | 从基线摘要转为按 schema 的逐文件校验 |
| `node scripts/migrate-content/cli.mjs plan` | `node src/cli/cli.mjs migrate --dry-run` | 统一报告格式；不写盘 |
| `node scripts/migrate-content/cli.mjs apply` | `node src/cli/cli.mjs migrate` | 同样更新 `config/path-redirects.json` 并校验重定向 |
| `node scripts/migrate-content/cli.mjs verify` | `node src/cli/cli.mjs report --strict` 或 `migrate --dry-run` | 检查项包含 `redirect-targets` 与 `redirect-integrity` |
| `node scripts/validate-content/cli.mjs validate` | `node src/cli/cli.mjs validate --strict` | 增加残留旧文件与 slug 唯一性检查 |
| `node scripts/validate-content/cli.mjs inject` | `node src/cli/cli.mjs fix-frontmatter` | 保留已有元数据，只刷新偏差字段；支持 `--dry-run`、`--force` |
| `node scripts/validate-content/cli.mjs summary` | `node src/cli/cli.mjs report --format=text` | 输出包含统计与错误/警告明细 |
| （无对应命令） | `node src/cli/cli.mjs index --check --strict` | 新增规范内容索引漂移检测 |

