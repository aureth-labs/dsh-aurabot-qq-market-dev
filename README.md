# AuraBot 模块市场

收录社区插件、脚本和人格，生成 AuraBot 使用的市场索引与下载镜像。

**[浏览市场](https://aureth-labs.github.io/dsh-aurabot-qq-market-dev/)** · [安装指南](https://aureth-labs.github.io/dsh-aurabot-qq-docs/guide/install-plugin) · [构建报告](https://github.com/aureth-labs/dsh-aurabot-qq-market-dev/blob/market/report.md)

## 投稿

把作品的 GitHub 文件链接加到对应的收录表，每行填写一个用英文双引号包住的 URL，不加逗号、注释或空行，然后提交 Pull Request。

[插件](data/registry/registry.jsonl) · [脚本](data/registry/scripts.jsonl) · [人格](data/registry/personas.jsonl) · [投稿与发布指南](https://aureth-labs.github.io/dsh-aurabot-qq-docs/dev/market-publish)

提交到 `main` 的非草稿 PR 如果只修改上述三张收录表中的一张或多张，且增删合计不超过 20 行、改动内容不超过 8 KiB，GitHub Actions 会自动审批。超出范围交给维护者审核。自动审批不验证外部插件内容，合并仍由维护者决定。

插件更新请递增版本号并发布 ZIP。市场每轮检查清单和发布记录，同版本且校验一致的 ZIP 可复用。脚本和人格每轮重新拉取，按文件内容计算 SHA-256，无需升级版本号。希望自动跟进更新时，请提交分支链接，指向固定提交的链接只会读取该提交的内容。
