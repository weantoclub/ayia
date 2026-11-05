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

