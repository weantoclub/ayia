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

## 3. 配置迁移

旧的硬编码路径由 `config/cli.yaml` 统一管理（扁平 `key: value` YAML 子集，不支持嵌套结构、数组或行内注释）：

```yaml
default_command: "report"
defaults.root: "."
defaults.report_dir: "reports"
defaults.schema: "config/content.schema.json"
defaults.redirects: "config/path-redirects.json"
defaults.manifest: "config/content-manifest.json"
defaults.index: "reports/content-index.json"
strict.max_errors: "0"
strict.fail_on_warnings: "true"
ci.report_filename: "ci-report.json"
ci.strict: "true"
```

优先级为 CLI 选项 > 配置文件 > 内置默认值。CI 中建议显式传入 `--strict`，避免依赖配置默认值变化；详细选项见 [usage.md](usage.md)。

## 4. 批量迁移标准流程

执行前确保工作树干净、已备份 `config/path-redirects.json` 与 `config/content-manifest.json`，且没有并发编辑。

```bash
# 1. 基线盘点（M1）：确认清单与工作树一致
npm run inventory:summary
npm run inventory:check

# 2. 演练迁移计划：只输出检查结果，不写文件
node src/cli/cli.mjs migrate --dry-run --format=json --out=reports/migrate-plan.json

# 3. 审查计划中的 planned / skipped / errors 与重定向差异
#    若出现 DESTINATION_COLLISION、REDIRECT_TARGET_CONFLICT 等，参见 error-codes.md

# 4. 应用迁移（写入规范目录与 config/path-redirects.json）
node src/cli/cli.mjs migrate --strict

# 5. 注入或刷新 front matter（先预览后应用）
node src/cli/cli.mjs fix-frontmatter --dry-run
node src/cli/cli.mjs fix-frontmatter

# 6. 全量校验 + 生成/更新索引
node src/cli/cli.mjs validate --strict
node src/cli/cli.mjs report --strict
node src/cli/cli.mjs index
node src/cli/cli.mjs index --check --strict

# 7. 回归单元测试
npm test
```

### 沙箱演练

对所有破坏性操作，推荐先在独立目录演练，避免污染主工作树：

```bash
node src/cli/cli.mjs migrate --root=/tmp/ayia-sandbox --dry-run --strict
node src/cli/cli.mjs report --root=/tmp/ayia-sandbox --strict --format=markdown
```

`--root` 指定语料根目录；必要时用 `--config`、`--schema`、`--redirects`、`--manifest` 指向沙箱内的对应文件。

## 5. 迁移后的目录与元数据变化

- 规范路径：`content/<year>/<theme>/<source-group>/<slug>.md`，`slug` 带 8 位小写十六进制后缀，保证全库唯一。
- 旧路径映射写入 `config/path-redirects.json`（`schemaVersion: 2.0.0`）；任何旧路径访问都应通过映射表解析，不得直接删除条目。
- 每篇文章具备七个必填 front matter 字段，`risk_notice` 使用统一风险提示，`status` 默认 `archived`，`checksum` 与正文归一化 SHA-256 绑定。
- `reports/content-index.json` 记录每篇文档的全文 SHA-256，用于检测未授权的正文改动。

## 6. 回滚与恢复

统一 CLI 不会自动删除已迁移文件；回滚需要人工按报告与重定向表执行：

1. 停止后续迁移与索引更新，保留 `reports/` 下的 JSON 报告作为审计证据。
2. 用版本控制恢复 `config/path-redirects.json` 与 `config/content-manifest.json` 到迁移前版本（不要使用会丢弃他人提交的 `git reset` / `git checkout`）。
3. 按 `path-redirects.json` 中的 `旧路径 -> 规范路径` 反向核对，将需要回退的文件复制回旧路径，并确认没有覆盖现存文件。
4. 重新运行 `npm run inventory:check` 与 `node src/cli/cli.mjs report --strict`，确认清单与重定向回到一致状态。
5. 若仅 front matter 需要回退，先运行 `fix-frontmatter --dry-run` 查看差异，再按版本化原文恢复后刷新 `checksum`。

## 7. 常见问题

- **迁移后 `LEGACY_FILE_REMAINING` 仍存在**：根目录有脚本未识别的 `.md` 文件；按 `error-codes.md` 中 `INVALID_LEGACY_METADATA` 处理命名后再迁移。
- **索引检查报 `INDEX_FILE_MODIFIED` 但正文未改**：通常是 `fix-frontmatter` 刷新了 `checksum`，全文哈希随之变化；确认 diff 后运行 `index` 更新基线。
- **strict 模式失败而普通模式通过**：存在警告（如 `LEGACY_FILE_REMAINING`）；`config/cli.yaml` 中 `ci.strict: true` 使 `validate` / `report` 默认严格，需清理警告来源或显式 `--strict=false`。
- **历史脚本与统一 CLI 结论不一致**：历史脚本读取的是 M1/M2/M3 快照逻辑，统一 CLI 以 `config/content.schema.json` 与 `config/path-redirects.json` 为准；以统一 CLI 报告为准并更新过期的配置文件。
