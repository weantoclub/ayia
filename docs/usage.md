# 使用与 CI 集成指南

本文说明统一 CLI（`src/cli/cli.mjs`，v5.0.0 / M5）的命令、选项、配置优先级、报告结构与 CI 用法。历史阶段脚本的用法见 [README.md](../README.md#历史阶段脚本) 与 [migration-guide.md](migration-guide.md)。

## 基本调用

```bash
node src/cli/cli.mjs <command> [options]
node src/cli/cli.mjs --help [command]
node src/cli/cli.mjs --version
```

省略 `<command>` 时执行 `config/cli.yaml` 的 `default_command`（默认 `report`）。选项解析支持：

- `--flag`（布尔开关）与 `--flag=true|false|1|0`；
- `--key=value` 与 `--key value`；
- camelCase / snake_case 归一化（例如 `--dryRun` 等价于 `--dry-run`）；
- 短别名 `-h`（help）、`-v`（version）、`-n`（dry-run）；
- `--` 之后的参数全部视为位置参数。

参数错误不抛异常，而是打印 `Invalid argument: ...` 与用法并以退出码 `2` 结束。

## 命令一览

| 命令 | 说明 | 是否写语料 |
| --- | --- | --- |
| `validate` | 校验规范语料的 front matter、schema、slug 唯一性与残留旧文件 | 否 |
| `migrate` | 计划或应用历史文件迁移，并校验重定向完整性 | 是（仅非 `--dry-run`） |
| `index` | 生成规范内容索引，或在 `--check` 下对比已存索引漂移 | 仅写索引文件 |
| `report` | 执行全部检查并输出机器可读 CI 报告 | 否 |
| `fix-frontmatter` | 检查并刷新 front matter 校验和与派生字段 | 是（仅非 `--dry-run`） |

