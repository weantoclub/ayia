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

