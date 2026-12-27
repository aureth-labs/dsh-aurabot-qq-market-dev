# AuraBot 插件市场

这里维护插件、脚本和人格的收录表，为 AuraBot 生成市场索引和下载镜像。

**[浏览插件市场](https://aureth-labs.github.io/dsh-aurabot-qq-docs/market)**

找到喜欢的作品后，在 AuraBot 控制台的「插件市场」搜索名称并安装。

## 投稿

按[投稿指南](https://aureth-labs.github.io/dsh-aurabot-qq-docs/dev/market-publish#提交收录链接)选择 `data/registry/` 下的收录表，每行添加一个作品的 GitHub 文件链接，再向 `main` 提交 Pull Request。

链接可以插在任意位置，无需手动调整其他行。合并后，GitHub Actions 会依次按作者和项目的首字母自动排序。
