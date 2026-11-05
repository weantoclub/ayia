# Changelog

本文件记录项目的版本化变更。版本号遵循语义化版本约定（`MAJOR.MINOR.PATCH`）；尚未发布的变更置于 `[Unreleased]`。里程碑标记（M1–M7）对应分阶段治理目标，日期采用本地时区（Asia/Shanghai）。

## [Unreleased]

### Added
- 规划 M8 端到端报告与发布标注收口（无代码变更）。

## [0.7.0] - 2026-11-17

### Added
- 重写 `README.md`：补齐完整目录结构、安装运行、新增内容流程、校验命令、退出码与故障排查速览。
- 新增 `docs/usage.md`：统一 CLI 命令与选项说明、配置优先级、报告信封、CI 集成与确定性输出约定。
- 新增 `docs/content-style-guide.md`：文章结构、元数据字段、主题分类、状态流转、风险提示标注模板与反诈合规红线。
- 新增 `docs/error-codes.md`：按阶段归类错误码字典、触发条件、定位方式与恢复步骤。
- 新增 `docs/migration-guide.md`：从 M1/M2/M3 历史脚本迁移到 M5 统一 CLI 的对照表、演练步骤与回滚说明。

### Changed
- README 中将风险提示与合规声明前置，明确语料仅用于合规审查与反诈研究。
- 统一文档中的命令示例为 `node src/cli/cli.mjs <command>`，并标注 `--dry-run` 与 `--strict` 的使用场景。

## [0.6.0] - 2026-11-16

### Added
- `tests/unit/frontmatter.test.mjs`：覆盖 `parseFrontMatter` / `serializeFrontMatter` / `encodeScalar` / `decodeScalar` 的正常解析、BOM、CRLF/LF、空值、重复键、非法 YAML 语法与序列化往返测试。
- `tests/helpers/fixtures.mjs`：提供规范文档、异常文档与元数据模板夹具。
- `tests/helpers/in-memory-fs.mjs`：提供内存文件系统辅助类（目录创建、读写、路径规范化与错误模拟）。

### Changed
- 测试套件采用 `node --test`，无需外部测试框架。

## [0.5.0] - 2026-09-26

### Added
- 统一 CLI `src/cli/cli.mjs`（schema v5.0.0，M5），提供 `validate`、`migrate`、`index`、`report`、`fix-frontmatter` 五个命令。
- `src/cli/args.mjs`：共享参数解析，支持 `--flag`、`--key=value`、`--key value`、camelCase 归一化与短别名 `-h/-v/-n`，错误收集后统一以退出码 `2` 返回。
- `src/cli/config.mjs`：扁平点号 YAML 子集加载器，支持 `config/cli.yaml` 默认值、缺失回退与类型化访问器。
- `src/cli/core.mjs`：可注入文件系统的检查原语，支持内容校验、索引构建与漂移对比、迁移计划/应用与重定向完整性校验、front matter 修复。
- `src/cli/report.mjs`：稳定 JSON 报告信封（`schemaVersion`、`milestone`、`status`、`summary`、`checks`、`errors`、`warnings`）、严格模式判定、文本与 Markdown 渲染，默认固定时间戳以保证可复现。
- `config/cli.yaml`：集中管理默认命令、路径、报告文件名与 CI 严格模式。

### Changed
- 报告默认时间戳固定为 `2026-09-26T00:00:00.000Z`，可用 `--timestamp` 覆盖。

## [0.4.0] - 2026-08-20

### Added
- `src/core/validation/frontmatter.mjs`：扁平 YAML front matter 解析与序列化，支持双引号/单引号标量、CRLF 输出与非法语法错误码。
- `src/core/validation/schema.mjs`：JSON Schema (draft 2020-12 子集) 加载与字段校验、严格公历日期校验、正文归一化 SHA-256 校验和、语料 slug 唯一性检查。
- `config/content.schema.json`（schema v3.0.0，M3）：定义 `title`、`source`、`theme`、`published_at`、`risk_notice`、`status`、`checksum` 七个必填字段及长度、模式与枚举约束。
- `scripts/validate-content/cli.mjs` 与 `scripts/validate-content/core.mjs`：`validate` / `inject` / `summary` 命令与确定性元数据推导。

### Fixed
- 防止 JS `Date` 溢出接受 2 月 30 日等非法日期。
- 防止重复键、嵌套 YAML 与不闭合的 front matter 被静默解析。

## [0.3.0] - 2026-07-14

### Added
- `scripts/migrate-content/core.mjs` 与 `scripts/migrate-content/cli.mjs`（M2）：主题分类、来源分组、安全路径校验、幂等迁移计划、执行与重定向完整性校验。
- `config/path-redirects.json`（schema v2.0.0）：旧根路径到 `content/<year>/<theme>/<source-group>/<slug>.md` 的映射表。
- 迁移前源文件内容哈希校验与 `DESTINATION_COLLISION` / `REDIRECT_TARGET_CONFLICT` 防冲突保护。

## [0.2.0] - 2026-06-27

### Added
- `scripts/inventory/core.mjs` 与 `scripts/inventory/cli.mjs`（M1）：基线扫描、编码与换行统计、重复组识别、清单生成与漂移检查。
- `package.json`：ESM 包声明与 `inventory:*` / `test` npm scripts。

### Changed
- 将原始中文 Markdown 语料纳入 `content/` 基线盘点范围。

## [0.1.0] - 2026-06-01

### Added
- 初始化仓库与 2026 年历史 Markdown 语料基线。
