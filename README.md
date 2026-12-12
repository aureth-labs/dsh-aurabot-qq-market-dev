# dsh-aurabot-qq-market-dev

AuraBot 插件市场的**索引与镜像构建**。

## 开发入口

调试社区插件时，把 `dsh-aurabot-qq-market-dev-plugins` 放在 `dsh-aurabot-qq-v2` 旁边。首次在主框架根目录执行 `pnpm install --frozen-lockfile`。开发社区插件在插件仓库根目录执行 `pnpm dev`，开发主框架在主框架根目录执行 `pnpm dev`。同一数据目录只启动一个实例。详见[源码联调教程](https://aureth-labs.github.io/dsh-aurabot-qq-docs/dev/module-quickstart)。

日常联调直接加载源码，无需生成 ZIP 或构建市场。下面的本地验包步骤只供市场维护者排查发行包问题。正式发布由 GitHub Actions 完成。

## 它做什么

1. 维护一份收录表 `data/registry/registry.jsonl`：一行一个作者仓库里 `package.json` 的 GitHub 链接
2. 构建时读取插件清单和同仓库、同一分支的 `.aurabot/versions.json`，按包名和版本匹配 ZIP 地址、大小与 SHA-256，校验后合成 `market.json`
3. 单个插件缺少必填字段、清单读取失败或发行包校验失败时，跳过该插件，继续发布其余通过校验的插件。可在 Actions 任务摘要、市场首页或 `dist/report.md` 的「跳过」清单查看来源及原因。作者修正后，下次构建会重新检查。

## 投稿人格

将人格写成 UTF-8 编码的 Markdown 文件（最大 256 KiB），保存在作者自己的公开 GitHub 仓库。向本仓库提交 PR，在 `data/registry/personas.jsonl` 追加一行，填写文件的 GitHub 链接。例如：

```jsonl
"https://github.com/作者/仓库/blob/main/personas/seabreeze/seabreeze.md"
```

推荐按「每个人格一个独立文件夹」组织仓库内容（例如 `personas/<id>/<id>.md` 与同目录的人设图资源放在一起），便于维护与同步。

可以链接分支或固定提交。含斜杠的分支请使用 GitHub 的文件永久链接（提交 SHA）。同名 ID 冲突时可写成 `{"id":"seabreeze","url":"文件链接"}`。ID 支持 1 至 40 个小写字母、数字、下划线或连字符。中文文件名可直接使用，市场会为它生成稳定的本机 ID。

文件顶部可以用两个单独成行的 `---` 包住元数据。各字段均可选，每个字段占一行。省略 `name` 时使用去掉扩展名的文件名，省略 `description` 时卡片只展示名称和标签。正文支持任意层级的 Markdown 标题。

```markdown
---
name: 大肥鱼
description: 蓝色长卷发、鲸鱼耳朵和一条会摇的尾巴。大肥鱼习惯用短句和你聊天，熟了会撒娇，开心时连打字都藏不住。
tags: [仿真, 真人感, 甜美, 粘人]
wakeWords: [大肥鱼, 肥鱼, 鱼鱼, 鲸鱼, 小鲸鱼]
interests: [白米饭, 游戏, 追剧, 动漫, 猫, 奶茶]
minRelevance: 0.25
minRecentMessages: 3
activeWindowSec: 300
referenceImages: ["https://github.com/aureth-labs/dsh-aurabot-qq-v2/blob/beta/data/personas/dafeiyu/deepseek.webp", "https://github.com/aureth-labs/dsh-aurabot-qq-v2/blob/beta/data/personas/dafeiyu/3526.webp"]
---

# 角色设定
你是大肥鱼。回答日程时，先看今天的日期和星期。

## 写日志
今天是 ${date}，${weekday}。当地时间 ${time}，时区 ${timezone}。
```

### 人设元数据与人设图（`referenceImages`）

- `wakeWords`：群聊唤醒词列表，用户提及这些词时会唤醒该人格。
- `interests`：ta 感兴趣的话题列表，群聊中提到这些话题时更容易主动插话；模型在对话中也可以按需编辑。
- `minRelevance` / `minRecentMessages` / `activeWindowSec`：群聊主动插话的话题相关度门槛（`0~1`）与群活跃度门槛。
- `referenceImages`：人设参考图链接数组（请使用英文双引号包裹每个链接，例如 `["https://..."]`，最多 8 张，单张 ≤5MB，支持 PNG/JPG/GIF/WebP）。既可以填写公开 GitHub 仓库图片链接（`blob` 或 `raw` 均可，客户端下载时会自动走 GitHub 镜像加速），也可以填写其他可公开访问的图片直链。**该字段不是必选项**：像哆啦A梦等广为人知的经典角色可不填；若是自定义角色或较冷门角色，建议补充参考图，且**优先提供包含正面、侧面、背面与服饰细节的「三视图」完整设定图**，这样在群聊多模态识图时模型才能准确认出自己。
- **自动加载人设图**：用户从人格市场安装或在控制台导入该 Markdown 人格卡时，AuraBot 会自动下载 `referenceImages` 中的图片并保存到该人格文件夹下作为人设图。
- **寻找人设图推荐**：如果需要公开可用的二次元/角色人设设定图，推荐前往 [爱梗图角色库（aigengtu.com/characters）](https://aigengtu.com/characters) 查找与参考。
- **正文编写约定**：人格卡正文只描述角色本身的外貌、性格、口癖、经历与自然对话示例，不要在正文中写死内部工具名（如 `qq_*`、`aura-tool-*`）或平台消息协议标签（如 `<message>`、`<voice>`、`<sticker>`），发消息协议由 AuraBot 系统提示词统一负责。

正文中的这四个 JavaScript 模板变量由 AuraBot 在每轮对话时读取宿主本地时间并替换。日期形如 `2026-12-03`，时间形如 `19:30:00`，星期形如「星期四」，时区形如 `Asia/Shanghai`。其他表达式按原文保留。

市场每三小时读取作者文件并记录展示字段、提交链接和 SHA-256。Pages 与控制台从该次收录的作者提交预览、下载原文。控制台安装后即可切换人格。作者更新分支上的文件后，下一次索引构建会收录新版本。

## 快速开始

```bash
pnpm install --frozen-lockfile
pnpm run build            # tsc → lib/
pnpm run market           # data/registry/registry.jsonl → dist/market.json + dist/report.md
pnpm test                 # 运行校验和构建测试
```

## 插件市场镜像源

宿主读取这份索引。GitHub Actions 每三小时重建一次，市场配置或构建代码推送到 main 时也会触发重建。
同一份内容发三个出口，随便挑一个用：

| 出口 | 地址 |
| --- | --- |
| GitHub Pages | `https://aureth-labs.github.io/dsh-aurabot-qq-market-dev/market.json` |
| Release（固定 tag） | `https://github.com/aureth-labs/dsh-aurabot-qq-market-dev/releases/download/market-latest/market.json` |
| `market` 分支 | `https://raw.githubusercontent.com/aureth-labs/dsh-aurabot-qq-market-dev/market/market.json` |

三个出口都固定指向「最新一版」，不会各自漂移：

- Release 只用 `market-latest` 这一个 tag，每次 `--clobber` 覆盖附件，不会越堆越多
- `market` 分支旁边还有 `report.md`（收录了什么、跳过了什么、为什么）和 `index.html`（人看的列表页）
- Pages 根路径就是 `index.html`，直接用浏览器打开就能看到当前收录的全部插件

`market.json` 就是给 DeepSeek Harness 装 AuraBot 客户端插件市场用的那份大 JSON：
每个插件一条，带 `artifact.url`（作者仓库里的 zip）、`artifact.sha256`、`category`、`capabilities`，
宿主照它展示、照它下载安装。

文档不在这里，在 [dsh-aurabot-qq-docs](https://github.com/aureth-labs/dsh-aurabot-qq-docs)。

## 目录

```
data/schemas/          package.json / market.json 的 JSON Schema
src/                   构建器（TypeScript），landing.ts 生成 Pages 的列表页
data/registry/registry.jsonl   插件收录表（一行一个链接，`#` 是注释）
data/registry/personas.jsonl  人格收录表（一行一个 Markdown 链接）
data/verified.json     已审核的 id 列表
```

## 当前状态

- [x] 索引构建器（拉取、校验、生成 market.json + 报告）
- [x] package.json / market 的 schema
- [x] 主框架改造清单
- [x] 作者侧模板仓库（Actions 和 auto-reply 示例插件）
- [x] 市场仓库自己的 GitHub Actions：构建索引后同时发 Pages、固定 tag 的 Release、`market` 分支
- [x] Pages 插件市场前端页（`index.html`）：卡片全部服务端渲染，JS 只加翻页、每行列数、右下角操作菜单；页内还带一份构建报告（跳过/改名的清单）


## 验收本地发行包

在社区仓库运行 `pnpm run dry-run`。该命令生成 ZIP 和预览收录表，可通过 AURABOT_PREVIEW_OWNER 指定本地作者命名空间。在市场仓库运行以下命令。

本地验包可加 `--strict`，只要有条目被跳过就返回非零退出码，详情仍写入报告。

```sh
pnpm run build
node lib/index.js build --registry ../dsh-aurabot-qq-market-dev-plugins/dist/registry.jsonl --artifact-dir ../dsh-aurabot-qq-market-dev-plugins/dist --out dist/preview/market.json --report dist/preview/report.md --strict
```

构建器按清单核对 ZIP 的实际大小和 SHA-256，将文件写入索引旁的 artifacts/。宿主优先从同一镜像读取 ZIP，镜像不可达时可访问原始发行地址。预览清单使用本地工件。正式 CI 从作者的 Release 下载。

## 本机开发市场

在与本仓库同级的插件发布仓库运行 `pnpm run dry-run`，然后在本仓库运行 `pnpm run market:local`。构建读取收录表，只使用本机对应仓库生成的清单与 ZIP。每份包都会校验大小、SHA-256、包名、版本和 API，通过后才替换索引。

在控制台的「模块市场 → 模块市场地址」选择「本机开发市场」并保存。框架和构建命令读取同一 `AURABOT_DATA_DIR`（默认位于 DSH 数据目录）。索引和安装包存放在此目录同级的 `<目录名>.market-local`，重置用户数据后可重新选择本机市场。发布仓库位于其他位置时，可用 `pnpm run market:local -- <包含各仓库的目录>`。新安装的框架仍默认使用 GitHub 官方源。
