# 内容写作与风险标注规范

本规范适用于 `content/<year>/<theme>/<source-group>/<slug>.md` 下的所有归档文章，以及新增或修订文章时的 front matter 编辑。语料用于合规审查与反诈研究，不是投放文案。

## 1. 路径与命名

```text
content/<year>/<theme>/<source-group>/<slug>.md
```

| 段 | 约束 |
| --- | --- |
| `<year>` | 4 位年份，当前语料为 `2026`；同时用于推导 `published_at` |
| `<theme>` | 必须取自 `plan`、`odds`、`platform`、`fast3`、`analysis`、`other` |
| `<source-group>` | 来源分组，如 `财经媒体`、`社区平台`、`搜索与工具`、`视频与内容`、`门户资讯`、`其他来源`；不得包含路径分隔符或控制字符 |
| `<slug>` | 形如 `<title-words>-<8位小写十六进制>`，例如 `大小双单规律-财经媒体-a201d035`；全库唯一，不含 `< > : " \ | ? *` 等非法字符 |

`slug` 末尾的 8 位哈希用于确定性地推导 `published_at`（月份与日期由十六进制数值计算并钳制到当月天数），因此不可随意改写；重命名文件会破坏重定向一致性与索引基线。

## 2. Front matter 契约

配置来源：`config/content.schema.json`（draft 2020-12 子集），额外禁止未知字段（`additionalProperties: false`）。仅支持扁平 `key: value` YAML，不支持嵌套映射、数组、块标量、锚点或行内注释；输出统一使用 CRLF 换行。

| 字段 | 类型与约束 | 填写规范 |
| --- | --- | --- |
| `title` | string，1–200 字符，首尾无空白 | 人类可读标题；由 slug 推导时去掉哈希后缀并以空格连接分词 |
| `source` | string，1–80 字符，首尾无空白 | 原始来源标签；`其他来源` 组默认写 `未知来源` |
| `theme` | enum：`plan` / `odds` / `platform` / `fast3` / `analysis` / `other` | 与目录 `<theme>` 一致；不确定时使用 `other` |
| `published_at` | `YYYY-MM-DD`，真实公历日期（1900–2100） | 不得出现 `2026-02-30` 之类溢出日期；由 slug 哈希推导或经人工确认 |
| `risk_notice` | string，1–300 字符，首尾无空白 | 必须包含合规风险提示，见第 4 节 |
| `status` | enum：`archived` / `review` / `approved` / `rejected` | 编辑生命周期状态，见第 3 节 |
| `checksum` | 小写 64 位十六进制 | 归一化正文（CRLF→LF、去除首尾空行）的 SHA-256；正文变更后必须刷新 |

示例：

```yaml
---
title: "大小双单规律 财经媒体"
source: 财经媒体
theme: odds
published_at: "2026-03-14"
risk_notice: "风险提示：本文为历史归档内容，涉及彩票与博彩推广信息，仅供合规审查与反诈研究，请勿参与任何赌博活动。"
status: archived
checksum: "a201d035...（小写 64 位 SHA-256）"
---
```

> 含冒号、引号、前后空格或 YAML 特殊字符的值由 `encodeScalar()` 自动加双引号；手工编辑时请优先使用 `node src/cli/cli.mjs fix-frontmatter` 生成，避免引号转义错误。

## 3. 主题分类与状态流转

主题分类（与 `scripts/migrate-content/core.mjs` 的 `classifyTheme` 一致）：

- `plan`：计划、导师带单、倍投、回血、上岸等宣称可控制开奖结果的内容；
- `odds`：大小单双、赔率、走势、公式、概率等玩法解说；
- `platform`：平台入口、代理、网址、邀请码等推广信息；
- `fast3`：快3 相关专名内容；
- `analysis`：分析与研究型内容；
- `other`：无法归类时的兜底分类。

状态流转：

```text
archived（默认，历史归档原文） -> review（人工复核中） -> approved（合规审查通过） / rejected（判定不合规）
```

- 新导入或批量迁移的文章默认 `status: archived`。
- 只有完成风险提示复核与来源核验后才可置为 `approved`；包含明确诈骗引流、可操作赌博链接的文本应置为 `rejected` 并保留原文证据，不得删除审计记录。

## 4. 风险提示标注规范

**所有文章必须设置 `risk_notice`，不允许留空、省略或仅写"仅供参考"。**

默认标准文案（`DEFAULT_RISK_NOTICE`）：

> 风险提示：本文为历史归档内容，涉及彩票与博彩推广信息，仅供合规审查与反诈研究，请勿参与任何赌博活动。

必须包含四个要素：

1. **性质声明**："历史归档内容"，表明不代表当前立场或推荐；
2. **风险类别**：明确提及"彩票与博彩推广信息"或相应具体风险；
3. **用途限定**："仅供合规审查与反诈研究"；
4. **行为禁令**："请勿参与任何赌博活动"。

如需针对特定文章扩展（例如涉及代理招募、私彩诈骗、诱导充值），可在标准文案后追加一句补充说明，总长度不得超过 300 字符，且不得弱化上述四要素。示例：

```yaml
risk_notice: "风险提示：本文为历史归档内容，涉及彩票与博彩推广信息，仅供合规审查与反诈研究，请勿参与任何赌博活动。文中提及的导师带单与代理返点涉嫌违法引流。"
```

## 5. 正文写作与合规红线

- **保留证据原貌**：正文保留历史抓取文本，除 CRLF 归一化、去除 BOM 与首尾多余空行外，不改写原始语义；如需注释，使用独立段落并标注"【归档注释】"。
- **禁止新增**：
  - 任何赌博平台链接、二维码、联系方式、代理邀请码或充值指引；
  - "稳赚""必中""回本""上岸"等收益承诺或确定性预测；
  - 把历史话术改写为面向读者的操作建议。
- **格式约定**：正文使用 CRLF 换行，不使用嵌套 YAML 扩展 front matter，不在 front matter 中加入未定义字段。
- **校验和一致性**：修改正文后必须运行 `node src/cli/cli.mjs fix-frontmatter` 刷新 `checksum`，随后运行 `node src/cli/cli.mjs validate --strict` 与 `node src/cli/cli.mjs index --check`；`CHECKSUM_MISMATCH` 会阻断提交。

## 6. 提交前检查清单

```bash
node src/cli/cli.mjs fix-frontmatter --dry-run   # 确认需要刷新的字段
node src/cli/cli.mjs fix-frontmatter             # 如需要，刷新校验和
node src/cli/cli.mjs validate --strict           # schema、slug、残留旧文件
node src/cli/cli.mjs index --check --strict      # 索引漂移
npm test                                         # 单元测试
```

人工确认：`title` / `source` / `risk_notice` 符合要求、`status` 与审查结论一致、`slug` 未被复用且重定向表无孤立条目。错误码含义见 [error-codes.md](error-codes.md)。
