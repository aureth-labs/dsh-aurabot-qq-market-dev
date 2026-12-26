import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const registries = new Set([
  'data/registry/registry.jsonl',
  'data/registry/scripts.jsonl',
  'data/registry/personas.jsonl',
])
const marker = '<!-- aurabot-registry-review -->'

function singleLine(pr) {
  return pr.changed_files === 1 &&
    ((pr.additions === 1 && pr.deletions === 0) || (pr.additions === 0 && pr.deletions === 1))
}

export function eligible(pr, files) {
  if (pr.state !== 'open' || pr.draft || pr.base.ref !== 'main' || !singleLine(pr)) return false
  const [file] = files
  if (files.length !== 1 || file.status !== 'modified' || !registries.has(file.filename)) return false
  if (file.additions !== pr.additions || file.deletions !== pr.deletions) return false
  const changes = file.patch?.split('\n').filter((line) => /^[+-]/.test(line))
  return changes?.length === 1 && changes[0][0] === (pr.additions ? '+' : '-')
}

export function review(api) {
  const pr = api('')
  if (pr.state !== 'open') return 'PR 已关闭'
  const files = singleLine(pr) ? api('/files') : []
  const approve = eligible(pr, files)
  const previous = api('/reviews', 'pages').filter(
    (item) =>
      item.user?.login === 'github-actions[bot]' &&
      item.body?.includes(marker) &&
      item.state === 'APPROVED',
  )
  const latest = api('')
  if (
    latest.head.sha !== pr.head.sha ||
    latest.base.sha !== pr.base.sha ||
    latest.base.ref !== pr.base.ref ||
    latest.draft !== pr.draft ||
    latest.state !== 'open'
  ) {
    return '审核期间 PR 有变化，等待下一次检查'
  }

  for (const item of previous) {
    if (approve && item.commit_id === pr.head.sha) continue
    api('/reviews/' + item.id + '/dismissals', 'PUT', {
      message: 'PR 已变化，撤销上一次收录表自动审批。',
    })
  }
  if (!approve) return '不符合自动审批条件，留给人工审核'
  if (previous.some((item) => item.commit_id === pr.head.sha)) return '当前提交已审批'

  api('/reviews', 'POST', {
    event: 'APPROVE',
    commit_id: pr.head.sha,
    body: marker + '\n仅在一张收录表中新增或删除一行。自动审批只检查路径和改动行数。',
  })
  return '已自动审批 ' + pr.head.sha
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const number = process.env.PR_NUMBER
  if (!/^[1-9]\d*$/.test(number)) throw new Error('PR 编号无效')
  const path = 'repos/' + process.env.GITHUB_REPOSITORY + '/pulls/' + number
  const api = (suffix, method, body) => {
    const args = ['api', path + suffix]
    if (method === 'pages') args.push('--paginate', '--slurp')
    if (body) args.push('--method', method, '--input', '-')
    const result = execFileSync('gh', args, {
      encoding: 'utf8',
      input: JSON.stringify(body),
      maxBuffer: 16 * 1024 * 1024,
    })
    if (!body) return method === 'pages' ? JSON.parse(result).flat() : JSON.parse(result)
  }
  try {
    console.log(review(api))
  } catch (error) {
    let detail
    try {
      detail = JSON.parse(error.stdout)
    } catch {
      throw error
    }
    const reason = JSON.stringify([detail.message, detail.errors].filter(Boolean))
    if (/not permitted to approve pull requests/i.test(reason)) {
      throw new Error(
        '仓库尚未允许 Actions 审批 PR。请管理员在 Settings → Actions → General → Workflow permissions 中启用 Allow GitHub Actions to create and approve pull requests，再重跑。' +
          reason,
      )
    }
    throw new Error(reason)
  }
}
