import type { BuildResult } from './build.js'

const cell = (text: string): string => text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')

export function remedy(reason: string, recovered = false): string {
  if (recovered) return '暂时保留上次记录。恢复访问后会自动重新校验，无需重复投稿。'
  if (/versions\.json/.test(reason)) return '在收录链接所在分支发布同名同版本的 ZIP，并将记录写入 .aurabot/versions.json。'
  if (/404/.test(reason)) return /发行包/.test(reason)
    ? '检查 Release 是否已公开，并确认 artifact.url 的标签和附件名与实际 ZIP 一致。'
    : '检查收录分支、文件路径和仓库的公开状态。'
  if (/SHA-256|摘要|大小/.test(reason)) return '重新下载发行包，核对实际字节数和 SHA-256，再同步发布记录。'
  if (/重复|冲突/.test(reason)) return '对照收录表更换重复的包名、文件名或 ID。'
  if (/HTTP 5|429|超时|fetch failed|断开/.test(reason)) return '上游暂时不可用。请稍后重试并检查上次发布的镜像。'
  if (/入口|ZIP|清单/.test(reason)) return '核对 ZIP 根目录的 package.json、版本和声明的入口文件，重新运行预检。'
  if (/脚本/.test(reason)) return '检查脚本文件名、分类和 apply 具名导出。'
  if (/人格/.test(reason)) return '检查 Markdown 文件名、正文、编码和引用图片。'
  return '按照投稿指南核对来源链接和文件格式，再运行预检。'
}

export function renderReport(result: BuildResult): string {
  const { index, failures, renamed } = result
  const skipped = failures.filter(f => !f.recovered)
  const lines = [
    '# 插件市场构建报告',
    '',
    `- 生成时间：${index.generatedAt}`,
    `- 收录成功：${index.entries.length}`,
    `- 收录人格：${index.personas?.length ?? 0}`,
    `- 收录脚本：${index.scripts?.length ?? 0}`,
    `- 跳过：${skipped.length}`,
    `- 重命名（id 冲突）：${renamed.length}`,
    '',
  ]

  if (result.blocked?.length) lines.push('## 已阻止发布', '', ...result.blocked.map(s => '- ' + cell(s)), '')
  const recovered = failures.filter(f => f.recovered)
  if (recovered.length) {
    lines.push('## 沿用上次记录', '', ...recovered.map(f => '- ' + cell(f.id ?? f.source) + ' · ' + cell(f.reason)), '')
  }
  if (result.removed?.length) lines.push('## 收录表已移除', '', ...result.removed.map(s => '- ' + cell(s)), '')
  if (skipped.length) {
    lines.push('## 跳过', '', '| 来源 | id | 原因 | 建议 |', '| --- | --- | --- | --- |')
    for (const failure of skipped) {
      lines.push(
        `| ${cell(failure.source)} | ${cell(failure.id ?? '')} | ${cell(failure.reason)} | ${cell(remedy(failure.reason))} |`,
      )
    }
    lines.push('')
  }

  if (renamed.length) {
    lines.push('## 重命名', '', '| 原 id | 改为 |', '| --- | --- |')
    for (const item of renamed) lines.push(`| ${cell(item.from)} | ${cell(item.to)} |`)
    lines.push('')
  }

  lines.push('## 已收录', '', '| id | 版本 | 分类 | 审核 |', '| --- | --- | --- | --- |')
  for (const entry of index.entries) {
    const mark = entry.verified ? '已审核' : '未审核'
    lines.push(`| ${cell(entry.id)} | ${cell(entry.version)} | ${entry.category} | ${mark} |`)
  }
  lines.push('')
  if (index.scripts?.length) {
    lines.push('## 已收录脚本', '', '| id | 名称 | 版本 | 作者 |', '| --- | --- | --- | --- |')
    for (const item of index.scripts) {
      lines.push(
        `| ${cell(item.id)} | ${cell(item.name)} | ${cell(item.version ?? '')} | ${cell(item.author ?? '')} |`,
      )
    }
    lines.push('')
  }
  return lines.join('\n')
}
