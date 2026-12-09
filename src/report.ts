import type { BuildResult } from './build.js'

const cell = (text: string): string => text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')

export function renderReport(result: BuildResult): string {
  const { index, failures, renamed } = result
  const lines = [
    '# 插件市场构建报告',
    '',
    `- 生成时间：${index.generatedAt}`,
    `- 收录成功：${index.entries.length}`,
    `- 收录人格：${index.personas?.length ?? 0}`,
    `- 收录脚本：${index.scripts?.length ?? 0}`,
    `- 跳过（清单或发行包无效）：${failures.length}`,
    `- 重命名（id 冲突）：${renamed.length}`,
    '',
  ]

  if (failures.length) {
    lines.push('## 跳过', '', '| 来源 | id | 原因 |', '| --- | --- | --- |')
    for (const failure of failures) {
      lines.push(
        `| ${cell(failure.source)} | ${cell(failure.id ?? '')} | ${cell(failure.reason)} |`,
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
