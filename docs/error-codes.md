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

