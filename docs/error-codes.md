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

