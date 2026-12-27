import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { checkSubmission } from './registry-integrity.mjs'
import { appendOnly, candidate, submission } from './registry-policy.mjs'

export { eligible } from './registry-policy.mjs'
const marker = '<!-- aurabot-registry-review -->'
const retry = '等待重新核对'
const same = (before, after) => after.state === 'open' && before.head.sha === after.head.sha &&
  before.base.sha === after.base.sha && before.base.ref === after.base.ref &&
  before.draft === after.draft && before.user?.login === after.user?.login

function registryFiles(repo, sha, paths) {
  const index = repo('/git/trees/' + sha + '?recursive=1')
  if (index.truncated) return
  const files = new Map()
  for (const path of paths) {
    const entry = index.tree.find(item => item.path === path)
    if (entry?.mode !== '100644' || entry.type !== 'blob' || entry.size > 1_000_000) return
    files.set(path, entry.sha)
  }
  return files
}

function readBlob(repo, sha) {
  const blob = repo('/git/blobs/' + sha)
  if (blob.encoding !== 'base64') throw Error('无法读取收录表')
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.from(blob.content, 'base64'))
}

function plan(pr, changes, repo) {
  const proposed = registryFiles(repo, pr.head.sha, changes.keys())
  const branch = repo('/branches/main')
  const main = branch.commit.sha
  const current = registryFiles(repo, main, changes.keys())
  if (!proposed || !current) return
  const registries = new Map()
  const dirty = pr.mergeable_state === 'dirty' && pr.mergeable === false
  if (dirty && (!pr.additions || changes.size !== 1)) return
  for (const [path, lines] of changes) {
    const base = readBlob(repo, current.get(path))
    registries.set(path, base)
    const existing = new Set(base.split(/\r?\n/))
    if (lines.some(line => existing.has(line) !== (pr.deletions > 0))) return
    if (!dirty) continue
    if (branch.protected !== false) return
    const diff = repo('/compare/' + main + '...' + pr.head.sha + '?per_page=1')
    const original = registryFiles(repo, diff.merge_base_commit.sha, [path])
    if (!original) return
    const content = appendOnly(readBlob(repo, original.get(path)), base, readBlob(repo, proposed.get(path)), lines)
    if (!content) return
    const tree = [{ path, type: 'blob', mode: '100644', content }]
    return { main, registries, update: { base_tree: branch.commit.commit.tree.sha, tree } }
  }
  return { native: true, main, registries }
}

function requestedChanges(reviews) {
  const decisions = new Map()
  for (const item of reviews) {
    if (['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(item.state)) decisions.set(item.user?.login, item.state)
  }
  return [...decisions.values()].includes('CHANGES_REQUESTED')
}

export async function review(api, repo, validate = checkSubmission) {
  const pr = api('')
  if (pr.state !== 'open') return 'PR 已关闭'
  const changes = candidate(pr) && submission(pr, api('/files'))
  const reviews = api('/reviews', 'pages')
  const previous = reviews.filter(item => item.user?.login === 'github-actions[bot]' &&
    item.body?.includes(marker) && item.state === 'APPROVED')
  const decision = changes && !requestedChanges(reviews) && plan(pr, changes, repo)
  let failures = []
  if (decision && pr.additions) {
    try {
      failures = await validate(changes, decision.registries)
    } catch (error) {
      console.error('无法完成收录校验', error)
      failures = ['无法完整读取或核对已登记的来源，请维护者检查构建日志后重试。']
    }
  }
  const latest = api('')
  if (!same(pr, latest)) return retry
  const sha = pr.head.sha
  for (const item of previous) {
    if (decision && !failures.length && item.commit_id === sha) continue
    api('/reviews/' + item.id + '/dismissals', 'PUT', { message: '收录表改动已变化，撤销旧的自动审批。' })
  }
  if (failures.length) {
    const note = '<!-- aurabot-integrity:' + sha + ' -->'
    const comments = '/issues/' + pr.number + '/comments'
    const body = note + '\n本次投稿未通过完整性校验，已暂停自动合并。请修复后重新提交或联系维护者复查。\n\n' +
      failures.map(line => '    ' + line.replace(/[\r\n]+/g, ' ').slice(0, 500)).join('\n')
    if (!repo(comments, 'pages').some(c => c.user.login === 'github-actions[bot]' && c.body.includes(note)))
      repo(comments, 'POST', { body })
    throw Error('投稿完整性校验失败')
  }
  if (!decision) return '不符合自动合并条件，留给人工审核'
  if (pr.mergeable == null || latest.mergeable !== pr.mergeable) return retry
  if (decision.native && !latest.mergeable) return '存在非追加冲突，留给人工审核'
  if (!previous.some(item => item.commit_id === sha)) {
    api('/reviews', 'POST', {
      event: 'APPROVE',
      commit_id: sha,
      body: marker + '\n仅' + (pr.additions ? '新增' : '删除') + (pr.additions + pr.deletions) +
        ' 条投稿者本人名下的镜像源。新增条目已通过完整性校验，未执行外部代码。',
    })
  }
  const checked = api('')
  if (!same(pr, checked) || checked.mergeable !== pr.mergeable) return retry
  if (repo('/branches/main').commit.sha !== decision.main) return retry
  if (decision.native) {
    const result = api('/merge', 'PUT', { sha, merge_method: 'squash' })
    if (result?.merged !== true) throw Error('GitHub 未确认合并成功')
  } else {
    const tree = repo('/git/trees', 'POST', decision.update)
    const commit = repo('/git/commits', 'POST', {
      tree: tree.sha, parents: [decision.main, sha],
      message: 'Merge registry submission #' + pr.number + ' (concurrent appends)',
    })
    if (!same(pr, api(''))) return retry
    repo('/git/refs/heads/main', 'PATCH', { sha: commit.sha, force: false })
  }
  return '已合并'
}

function request(path, method, body) {
  const args = ['api', 'repos/' + process.env.GITHUB_REPOSITORY + path]
  if (method === 'pages') args.push('--paginate', '--slurp')
  if (body) args.push('--method', method, '--input', '-')
  const result = execFileSync('gh', args, {
    encoding: 'utf8', input: JSON.stringify(body), maxBuffer: 16 * 1024 * 1024,
  })
  return method === 'pages' ? JSON.parse(result).flat() : JSON.parse(result)
}

async function run(number) {
  if (!/^[1-9]\d*$/.test(number)) throw Error('PR 编号无效')
  const api = (path, ...args) => request('/pulls/' + number + path, ...args)
  for (let attempt = 0; attempt < 5; attempt++) {
    if (attempt) await delay(2000 * attempt)
    try {
      const result = await review(api, request)
      if (result === retry) continue
      console.log('#' + number + ' ' + result)
      if (result === '已合并') appendFileSync(process.env.GITHUB_OUTPUT, 'merged=true\n')
      return
    } catch (error) {
      if (attempt < 4 && /HTTP (405|409|422)|not a fast forward/i.test(error.stderr || '')) continue
      throw error
    }
  }
  throw Error('PR 持续变化或 GitHub 尚未完成合并检查')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const numbers = process.env.PR_NUMBER
    ? [process.env.PR_NUMBER]
    : request('/pulls?state=open&base=main&per_page=100', 'pages').map(pr => pr.number)
  for (const number of numbers) {
    try {
      await run(number)
    } catch (error) {
      console.error('#' + number + ' 未完成自动审核', error.stderr || error.message)
      process.exitCode = 1
    }
  }
}
