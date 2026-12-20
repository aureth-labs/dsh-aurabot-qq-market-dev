import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const registries = new Set([
  'data/registry/registry.jsonl',
  'data/registry/scripts.jsonl',
  'data/registry/personas.jsonl',
])
const maxLines = 20
const maxBytes = 8192
const marker = '<!-- aurabot-registry-review -->'

export function eligible(pr, files) {
  if (pr.state !== 'open' || pr.draft || pr.base.ref !== 'main') return false
  if (!files.length || files.length !== pr.changed_files || files.length > registries.size)
    return false

  let lines = 0
  let bytes = 0
  for (const file of files) {
    if (file.status !== 'modified' || !registries.has(file.filename) || !file.patch) return false
    // 二进制文件、空变更及不完整的 diff 都交给人工审核。
    const changes = file.patch.split('\n').filter((line) => /^[+-]/.test(line))
    if (!changes.length || changes.length !== file.additions + file.deletions) return false
    lines += changes.length
    for (const line of changes) bytes += Buffer.byteLength(line.slice(1))
  }
  return lines === pr.additions + pr.deletions && lines <= maxLines && bytes <= maxBytes
}

export function review(api) {
  const pr = api('')
  if (pr.state !== 'open') return 'PR 已关闭'
  const small = pr.changed_files <= registries.size && pr.additions + pr.deletions <= maxLines
  const files = small ? api('/files') : []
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
    body: marker + '\n仅修改收录表，变更量在自动审批范围内。此审批仅检查文件路径和改动大小。',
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
    // gh 的状态码不区分仓库权限与请求格式错误，保留 API 给出的具体原因。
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
