# 错误码与故障排查

本字典列出统一 CLI 与历史阶段脚本产生的错误码、触发条件与恢复步骤。报告中的每条 `errors` / `warnings` 均包含 `code`、`message`，通常还带 `path`、`field`、`check`。按 `--format=json` 可查看完整列表（文本控制台仅显示前 20 条错误）。

## 0. 退出码与状态

| 退出码 / 状态 | 来源 | 说明 |
| --- | --- | --- |
| `0` / `pass` | `src/cli/cli.mjs` | 检查通过 |
| `0` / `dry-run` | `src/cli/cli.mjs` | 预览模式，未修改文件 |
| `1` / `fail` | `src/cli/cli.mjs` | 错误数超过 `--max-errors`，或 `--strict` 下存在警告；也可能是命令执行异常 |
| `2` | `src/cli/cli.mjs` | CLI 参数错误或 `config/cli.yaml` 解析失败 |

CLI 参数与配置错误文本（非报告 `code`）：`Unknown option "<name>"`、`Option "--<name>" requires a value`、`Option "--<name>" requires a non-empty value`、`Option "--<name>" expects an integer`、`Option "--<name>" must be >= 0`、`Option "--<name>" must be one of: json, text, markdown`、`Unknown command "<cmd>"`、`Unexpected arguments: ...`、`CLI configuration error: Invalid CLI config line <n>`。处理：运行 `node src/cli/cli.mjs --help`，检查选项拼写与 `config/cli.yaml` 是否为扁平 `key: value` 格式。

## 1. Front matter 解析与序列化（M3）

| Code | 触发条件 | 处理建议 |
| --- | --- | --- |
| `FRONT_MATTER_NOT_STRING` | 输入不是字符串 | 检查文件编码与读取流程 |
| `FRONT_MATTER_MISSING` | 文档未以 `---` 开头 | 运行 `node src/cli/cli.mjs fix-frontmatter` 注入元数据；确认路径符合 `content/<year>/<theme>/<source-group>/<slug>.md` |
| `FRONT_MATTER_UNCLOSED` | 缺少结束 `---` | 补上结束分隔符；检查是否存在截断 |
| `FRONT_MATTER_MALFORMED_LINE:<n>` | 第 `<n>` 行不是合法 `key: value` | 删除嵌套 YAML、列表或缩进；参考 [content-style-guide.md](content-style-guide.md) |
| `FRONT_MATTER_DUPLICATE_KEY:<key>` | 同一键重复出现 | 保留一个正确值，删除重复行 |
| `FRONT_MATTER_INVALID_QUOTED_SCALAR:<key>` | 双引号内容转义非法 | 改用无引号纯文本或由 `fix-frontmatter` 重新序列化 |
| `FRONT_MATTER_UNSUPPORTED_YAML_SYNTAX:<key>` | 使用 `[ ] { } & * ! \| > % @ \` #` 或行内注释 | 仅使用扁平标量；含特殊字符时用双引号包裹 |
| `INVALID_FRONT_MATTER_KEY:<key>` | 序列化时键名不匹配 `[A-Za-z_][A-Za-z0-9_]*` | 删除未知/非法字段 |
| `EMPTY_DOCUMENT` | 文档为空或全空白 | 移除空文件，或补齐正文后重新运行 `fix-frontmatter` |

## 2. Schema 与元数据校验（M3）

| Code | 字段 / 触发条件 | 处理建议 |
| --- | --- | --- |
| `INVALID_CONTENT_SCHEMA` | `config/content.schema.json` 缺少 `type: object` 或 `required` | 恢复 schema 文件至版本化内容 |
| `METADATA_NOT_OBJECT` | front matter 解析结果不是对象 | 检查分隔符与键值行 |
| `MISSING_FIELD` | 缺少七个必填字段之一或为空 | 补齐 `title`、`source`、`theme`、`published_at`、`risk_notice`、`status`、`checksum` |
| `UNKNOWN_FIELD` | 出现 schema 未定义字段 | 删除额外字段；`additionalProperties: false` |
| `FIELD_TYPE_INVALID` | 字段非字符串 | 所有元数据值必须以字符串形式书写 |
| `FIELD_EMPTY` | 低于 `minLength` | 填写非空值；`risk_notice` 按规范模板填写 |
| `FIELD_TOO_LONG` | 超过 `maxLength`（`title` 200、`source` 80、`risk_notice` 300） | 精简文本，不削弱风险提示四要素 |
| `FIELD_PATTERN_INVALID` | 不满足首尾非空白、日期格式或校验和正则 | 检查前后空格、引号转义与 64 位小写十六进制 |
| `FIELD_ENUM_INVALID` | `theme` 或 `status` 不在枚举内 | 使用允许的 `plan/odds/platform/fast3/analysis/other` 与 `archived/review/approved/rejected` |
| `INVALID_DATE` | `published_at` 不是真实公历日期（如 `2026-02-30`） | 由 slug 哈希推导或填写合法日期，年份 1900–2100 |
| `CHECKSUM_MISMATCH` | `checksum` 与归一化正文 SHA-256 不一致 | 运行 `node src/cli/cli.mjs fix-frontmatter` 刷新 |
| `INVALID_SLUG` | slug 含非法字符或缺少字母数字 | 按命名规范重命名文件并同步重定向 |
| `DUPLICATE_SLUG` | 两个文件路径对应同一 slug | 为冲突文件分配唯一 8 位哈希后缀，避免覆盖归档 |

## 3. 迁移与重定向（M2 / M5）

| Code | 触发条件 | 处理建议 |
| --- | --- | --- |
| `INVALID_LEGACY_METADATA` | 旧文件名无法解析出年份、标题、来源结构 | 对照 [content-style-guide.md](content-style-guide.md) 手工命名后重试 |
| `INVALID_YEAR` | 旧文件名年份不在允许范围 | 核对来源年份，必要时人工归类 |
| `INVALID_HASH` | 文件哈希不满足格式要求 | 重新运行 `npm run inventory:scan` 生成基线 |
| `UNSAFE_DESTINATION_PATH` | 目标路径含路径穿越或非法字符 | 修正来源分组/slug，禁止 `..` 与分隔符 |
| `UNSAFE_DESTINATION` | 应用阶段目标路径被判定不安全 | 中止迁移，检查 `config/path-redirects.json` 是否被手工篡改 |
| `REDIRECT_TARGET_CONFLICT` | 已有重定向指向不同目标 | 核对旧路径归属，避免重复映射 |
| `ALREADY_MIGRATED` | 计划阶段跳过已迁移文件 | 正常跳过；如需复核运行 `migrate --strict` |
| `DESTINATION_COLLISION` | 多个来源映射到同一目标 | 为冲突来源分配不同 slug 后缀后重新演练 |
| `DESTINATION_ALREADY_EXISTS` | 应用时目标文件已存在 | 确认是否为重复导入；不要直接覆盖归档 |
| `SOURCE_CHANGED_DURING_MIGRATION` | 源文件内容在计划与执行之间变化 | 重新执行 `migrate --dry-run` 与 `migrate`，确保工作树稳定 |
| `DESTINATION_HASH_MISMATCH` | 移动后目标文件哈希与计划不符 | 排查并发写入或磁盘错误，恢复备份后重试 |
| `READ_FAILED:<errno>` / `IO_ERROR:<errno>` / `FILE_READ_FAILED` | 文件系统读写失败 | 检查权限、磁盘空间与路径是否存在 |
| `INVALID_BYTES` / `INVALID_UTF8` / `CONTROL_CHARACTER` / `UTF8_BOM_PRESENT` / `REPLACEMENT_CHARACTER` | 编码异常或含控制字符（M1 基线检查） | 用 UTF-8 无 BOM 重新保存；保留原始基线记录用于审计 |
| `MIGRATION_PLAN_ERROR` | 计划阶段通用错误 | 查看 `message` 并定位对应 `sourcePath` |
| `REDIRECT_MISSING_TARGET` | 重定向目标文件不存在 | 恢复目标文件或更新 `config/path-redirects.json` |
| `REDIRECT_UNMAPPED_LEGACY` | 存在旧文件但无重定向映射 | 运行 `node src/cli/cli.mjs migrate` 生成映射 |
| `REDIRECT_HASH_MISMATCH` | 目标内容与清单哈希不一致 | 核对是否被编辑；必要时刷新清单并复核 |
| `REDIRECT_UNSAFE_TARGET` | 重定向目标不在安全 `content/` 路径内 | 删除非法条目并重新生成重定向表 |

## 4. 索引与完整性（M5）

| Code | 触发条件 | 处理建议 |
| --- | --- | --- |
| `INDEX_MISSING` | `index --check` 找不到已存基线 | 运行 `node src/cli/cli.mjs index` 生成基线 |
| `INDEX_FILE_ADDED` | 当前语料出现基线未记录的文件 | 确认属于本次新增后运行 `index` 更新基线 |
| `INDEX_FILE_REMOVED` | 基线记录的文件已不存在 | 确认是否误删；归档文件不应直接删除 |
| `INDEX_FILE_MODIFIED` | 文档全文 SHA-256 变化 | 核对 diff；若是校验和刷新，确认正文未变后更新索引 |
| `INDEX_METADATA_INVALID` | 索引构建时 front matter 解析失败 | 按第 1、2 节修复 front matter |
| `CHECK_FAILED` | 字符串形式或未分类检查失败的兜底 code | 读取 `message` 与 `check` 字段定位具体检查项 |
| `LEGACY_FILE_REMAINING` | 根目录仍有未迁移 `.md`（警告） | 运行 `migrate --dry-run` 检查计划后执行迁移；`--strict` 下会失败 |

## 5. 历史文件名与基线诊断（M1）

`scripts/inventory/core.mjs` 与 `tests/migrate-content.test.mjs` 中还会出现以下文件名/基线诊断码：`FILENAME_EMPTY`、`FILENAME_NOT_MARKDOWN`、`FILENAME_PATH_COMPONENT`、`FILENAME_UNBALANCED_LEADING_BRACE`、`FILENAME_NO_KICKER_SEPARATOR`、`FILENAME_ASCII_COLON`、`FILENAME_SOURCE_CONTAINS_COLON`、`FILENAME_SOURCE_EMPTY`、`FILENAME_TOPIC_EMPTY`、`FILENAME_TOPIC_TOO_LONG`、`FILENAME_CONTROL_CHAR`、`FILENAME_SURROUNDING_WHITESPACE`、`FILENAME_YEAR_UNEXPECTED`、`FILENAME_PATTERN_MISMATCH`、`FILENAME_TITLE_MISMATCH`、`FILENAME_RECOVERED`、`FILENAME_SURROUNDING_WHITESPACE`、`TITLE_MISSING`、`TITLE_TOO_LONG`、`TITLE_PROMO_DELIMITER_MISSING`、`PROMO_HEADER_MISSING`、`HEADLINE_BLOCK_MISSING`、`DIGEST_SECTION_MISSING`、`CONTENT_EMPTY`、`FILE_EMPTY`、`MIXED_LINE_ENDINGS`、`CRLF_LINE_ENDINGS`、`PARSE_FAILED`。这些码用于解释原始文件为何被判定为需清洗或无法自动迁移；按 `message` 定位文件后参考 [migration-guide.md](migration-guide.md) 处理。

## 6. 标准排查流程

1. **定位范围**：运行 `node src/cli/cli.mjs report --strict --format=json --out=reports/debug.json`，从 `checks` 中找出 `ok: false` 的项。
2. **优先修复元数据**：`CHECKSUM_MISMATCH`、front matter 解析错误先运行 `node src/cli/cli.mjs fix-frontmatter --dry-run`，确认差异后执行 `fix-frontmatter`。
3. **再处理迁移/重定向**：根目录残留文件或重定向异常时运行 `node src/cli/cli.mjs migrate --dry-run`，核对计划与 `config/path-redirects.json` 后再应用。
4. **重建索引**：内容稳定后运行 `node src/cli/cli.mjs index`，再以 `index --check --strict` 复查无漂移。
5. **回归验证**：运行 `npm test` 与 `node src/cli/cli.mjs report --strict`，确认退出码为 `0`。
6. **仍无法恢复**：从 git 恢复 `config/path-redirects.json` 与出错文章（勿使用 `git reset` / `git checkout` 覆盖他人提交），按 [migration-guide.md](migration-guide.md) 的回滚流程在沙箱 `--root` 中演练后再应用。
