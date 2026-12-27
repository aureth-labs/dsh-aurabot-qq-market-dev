# AuraBot 模块市场

收录社区插件、脚本和人格，生成 AuraBot 使用的市场索引与下载镜像。

**[浏览市场](https://aureth-labs.github.io/dsh-aurabot-qq-market-dev/)** · [安装指南](https://aureth-labs.github.io/dsh-aurabot-qq-docs/guide/install-plugin) · [构建报告](https://github.com/aureth-labs/dsh-aurabot-qq-market-dev/blob/market/report.md)

## 投稿

把作品的 GitHub 文件链接加到对应的收录表，每行填写一个用英文双引号包住的 URL，不加逗号、注释或空行，然后提交 Pull Request。

[插件](data/registry/registry.jsonl) · [脚本](data/registry/scripts.jsonl) · [人格](data/registry/personas.jsonl) · [投稿与发布指南](https://aureth-labs.github.io/dsh-aurabot-qq-docs/dev/market-publish)

向 `main` 提交非草稿 PR 时，GitHub Actions 会按整份 PR 核对投稿者的 GitHub 账号和每条链接的仓库所有者。仅新增或仅删除本人名下 1 至 10 条有效格式的链接，可自动审批、合并并刷新市场镜像。三张收录表合计计数，允许涉及本人的多个仓库。自动审批不审核外部代码。

混合增删、替换、超额、涉及他人、改动其他文件或收到修改请求时，交由维护者审核。多人同时在同一张表末尾追加时，仅在原有行完整保留且分支未受保护时自动解决追加冲突，其他冲突保留给维护者。

插件更新请递增版本号并发布 ZIP。市场每轮检查清单和发布记录，同版本且校验一致的 ZIP 可复用。脚本和人格每轮重新拉取，按文件内容计算 SHA-256，无需升级版本号。希望自动跟进更新时，请提交分支链接，指向固定提交的链接只会读取该提交的内容。

## 独立市场与控制台主题

独立市场默认使用「哦鲸鲸」深色。文档中的 `?embed=1` 页面首次打开时跟随所在文档的明暗模式。右上角调色板可切换四套配色、深浅模式或跟随系统。选择会保存在当前浏览器。

构建会将 [AuraBot 控制台](https://github.com/aureth-labs/dsh-aurabot/tree/v2/client)的配色、背景、交互组件和市场样式一起打包到 HTML。源码快照位于 [vendor/canvas](vendor/canvas)，具体版本见 [REVISION](vendor/canvas/REVISION)。普通构建和 GitHub Actions 只需要市场仓库。

更新组件时，将主仓库放在同级目录 `dsh-aurabot-qq-v2` 或通过 `CANVAS_REPO` 指定路径，执行 `pnpm run sync:canvas <提交哈希>`。检查变更并运行 `pnpm run check` 和 `pnpm test`。同步脚本保留市场的 React 入口和导出文件，修改组件接口时需要一起更新 `src/landing/canvas.d.ts`。组件来源包括 [AffectUI](https://github.com/flohoeller/affectui)、[OpenAffectUI](https://github.com/DragonCuds/openaffectui)、[React Bits](https://github.com/DavidHDev/react-bits) 和 [NumberFlow](https://github.com/barvian/number-flow)。

## 在 Fork 中验证

已有 Fork 请先同步官方 `main` 分支。启用 Actions 后，向 Fork 的 `main` 推送收录表等市场改动，或手动运行 **Market**，即可执行类型检查、测试和索引构建，并在运行页面下载构建产物。无需配置 GitHub Pages。

只有官方仓库执行定时重建、发布 Pages、更新 Release 和 `market` 分支，以及自动审批和合并投稿。Fork 的定时运行可能显示为已跳过。从 Fork 向官方仓库提交的 PR 仍按上述规则审核。
