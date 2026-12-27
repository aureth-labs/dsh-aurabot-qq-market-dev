import test from 'node:test'
import assert from 'node:assert/strict'
import { eligible, review as runReview } from '../.github/scripts/registry-review.mjs'
import { appendOnly } from '../.github/scripts/registry-policy.mjs'

const entry = (name, owner = 'Wilidy') =>
  JSON.stringify('https://github.com/' + owner + '/aurabot-v2-plugins/blob/main/modules/' + name + '/package.json')
const trio = ['family-tasks', 'memory-grade', 'memory-converter'].map(name => entry(name))
const path = 'data/registry/registry.jsonl'
const existing = entry('prior', 'Another') + '\n'

function change(rows, remove = false, filename = path) {
  const stats = { additions: remove ? 0 : rows.length, deletions: remove ? rows.length : 0 }
  return {
    pr: {
      ...stats, number: 9, user: { login: 'wilidy', type: 'User' },
      state: 'open', draft: false, changed_files: 1, mergeable: true, mergeable_state: 'clean',
      base: { ref: 'main', sha: 'base' }, head: { sha: 'head' },
    },
    file: {
      ...stats, filename, status: 'modified',
      patch: '@@ -1 +1,2 @@\n ' + existing + rows.map(row => (remove ? '-' : '+') + row).join('\n'),
    },
  }
}

test('整份 PR 只允许本人单向新增或删除 1 到 10 条，按账号而不是仓库名计数', async () => {
  for (const remove of [true, false]) {
    for (const size of [0, 1, 3, 10, 11]) {
      const rows = Array.from({ length: size }, (_, n) =>
        entry(n).replace('aurabot-v2-plugins', 'repo-' + n))
      const { pr, file } = change(rows, remove)
      assert.equal(eligible(pr, [file]), size > 0 && size <= 10)
    }
    for (const rows of [[entry('x', 'other')], [...trio, entry('x', 'other')], [trio[0], trio[0]]]) {
      const { pr, file } = change(rows, remove)
      assert.equal(eligible(pr, [file]), false)
    }
  }
})

test('收录表合计计数，三种投稿按各自文件格式检查', async () => {
  const { pr, file } = change(trio)
  const script = change(['"https://github.com/Wilidy/r/blob/main/hello.js"'], false, 'data/registry/scripts.jsonl')
  const persona = change(['"https://github.com/wilidy/r/blob/main/小鱼.md"'], false, 'data/registry/personas.jsonl')
  const files = [file, script.file, persona.file]
  const mixed = { ...pr, changed_files: 3, additions: 5 }
  assert.ok(eligible(mixed, files))
  assert.ok(!eligible({ ...mixed, additions: 11 }, [change(Array.from({ length: 9 }, (_, n) => entry(n))).file, ...files.slice(1)]))
  assert.ok(!eligible(pr, [{ ...file, filename: persona.file.filename }]))
  assert.ok(!eligible(mixed, files.slice(0, 2)))
  assert.ok(!eligible(mixed, [file, script.file, script.file]))
})

test('拒绝伪装链接、其他作者、改写、路径绕行、缺失和截断的补丁', async () => {
  for (const line of ['"new"', '{}', '{"owner":"wilidy","url":"https://other.test"}', '',
    '"https://github.com/Wilidy/../blob/main/package.json"',
    '"https://github.com/Wilidy/repo/blob/main/%2e%2e/package.json"',
    '"https://github.com/Wilidy/repo/blob/main/%2F/package.json"',
    '"https://github.com/Wilidy/repo/blob/main/package.json?foo"',
    '"https://github.com/Wilidy/repo/blob/main/other.json"',
    '"https://github.com/Wilidy-x/repo/blob/main/package.json"',
    '"https://github.com@other.com/Wilidy/repo/blob/main/package.json"',
    '"https://github.com/Other/repo/blob/Wilidy/main/package.json"']) {
    const { pr, file } = change([line])
    assert.ok(!eligible(pr, [file]), line)
  }
  const { pr, file } = change(trio)
  for (const alt of [{ filename: 'README.md' }, { filename: 'data/registry/other.jsonl' },
    { status: 'renamed' }, { status: 'removed' }, { patch: undefined }, { patch: '@@' },
    { patch: file.patch.split('\n').slice(0, -1).join('\n') }, { patch: file.patch + '\n-x' }]) {
    assert.ok(!eligible(pr, [{ ...file, ...alt }]))
  }
  for (const alt of [{ draft: true }, { state: 'closed' }, { base: { ref: 'next' } },
    { user: { login: 'Wilidy', type: 'Bot' } }, { user: null }, { deletions: 1 }, { additions: 1 }]) {
    assert.ok(!eligible({ ...pr, ...alt }, [file]))
  }
})

function fixture(dirty = false) {
  const { pr, file } = change(trio)
  if (dirty) Object.assign(pr, { mergeable: false, mergeable_state: 'dirty', base: { ref: 'main', sha: 'old' } })
  const calls = []
  const reviews = []
  const blobs = {
    old: existing,
    head: existing + trio.join('\n') + '\n',
    base: existing + entry('second', 'Someone') + '\n',
  }
  const settings = { protected: false, mode: '100644' }
  const api = (suffix, method, body) => {
    if (body) {
      calls.push({ suffix, method, body })
      return { merged: true }
    }
    if (suffix === '/reviews') return reviews
    if (suffix === '/files') return [file]
    assert.equal(suffix, '')
    return structuredClone(pr)
  }
  const repo = (suffix, method, body) => {
    if (body) {
      calls.push({ suffix, method, body })
      return { sha: 'new-' + suffix }
    }
    if (suffix.startsWith('/git/trees/')) return {
      tree: [{ path, type: 'blob', mode: settings.mode, sha: suffix.slice(11).split('?')[0] }],
    }
    if (suffix.startsWith('/git/blobs/')) return {
      encoding: 'base64', content: Buffer.from(blobs[suffix.slice(11)]).toString('base64'),
    }
    if (suffix === '/branches/main') return {
      protected: settings.protected, commit: { sha: 'base', commit: { tree: { sha: 'current-tree' } } },
    }
    if (suffix === '/compare/base...head?per_page=1') return { merge_base_commit: { sha: 'old' } }
    assert.fail(suffix)
  }
  return { api, repo, pr, calls, file, reviews, blobs, settings }
}

test('按审核过的 SHA 自动合并；已有机器审批也会合并且不重复审批', async () => {
  const { api, repo, calls, reviews, file } = fixture()
  assert.equal(await review(api, repo), '已合并')
  assert.deepEqual(calls.map(c => c.suffix), ['/reviews', '/merge'])
  assert.equal(calls[0].body.event, 'APPROVE')
  assert.equal(calls[0].body.commit_id, 'head')
  assert.equal(calls[1].body.sha, 'head')
  const approval = { id: 1, user: { login: 'github-actions[bot]' }, state: 'APPROVED', ...calls[0].body }
  reviews.push(approval, { ...approval, id: 2, user: { login: 'maintainer' } }, { ...approval, id: 3, body: 'other' })
  calls.length = 0
  await review(api, repo)
  file.filename = 'other'
  await review(api, repo)
  assert.deepEqual(calls.map(c => c.suffix), ['/merge', '/reviews/1/dismissals'])
})

test('并发追加只在当前主分支上补入已核对的条目，保留其他人的新增和顺序', async () => {
  const { calls, api, repo, blobs } = fixture(true)
  blobs.base = entry('inserted', 'Another') + '\n' + blobs.base
  assert.equal(await review(api, repo), '已合并')
  assert.deepEqual(calls.map(c => c.suffix), ['/reviews', '/git/trees', '/git/commits', '/git/refs/heads/main'])
  assert.equal(calls[1].body.base_tree, 'current-tree')
  assert.equal(calls[1].body.tree[0].content, blobs.base + trio.join('\n') + '\n')
  assert.deepEqual(calls[2].body.parents, ['base', 'head'])
  assert.equal(calls[3].body.force, false)
  assert.equal(appendOnly(existing, blobs.head, blobs.head, trio), undefined)
  assert.equal(appendOnly(existing, 'changed\n', blobs.head, trio), undefined)
})

test('保护分支、非普通文件、非追加冲突、要求修改或重复投稿不审批、不写入', async () => {
  for (const alter of [
    f => { f.settings.protected = true },
    f => { f.settings.mode = '100755' },
    f => { f.blobs.base = 'changed\n' },
    f => { f.blobs.head += entry('extra') + '\n' },
    f => { f.reviews.push({ user: { login: 'human' }, state: 'CHANGES_REQUESTED' }) },
    f => { f.blobs.base += trio[1] + '\n' },
  ]) {
    const f = fixture(true)
    alter(f)
    assert.match(await review(f.api, f.repo), /人工审核/)
    assert.deepEqual(f.calls, [])
  }
})

test('仅删除本人条目时自动合并，删除发生冲突时保留人工审核', async () => {
  for (const dirty of [false, true]) {
    const f = fixture(dirty)
    const { file } = change(trio, true)
    Object.assign(f.file, file)
    Object.assign(f.pr, { additions: 0, deletions: 3 })
    f.blobs.base = f.blobs.head
    f.blobs.head = existing
    await review(f.api, f.repo)
    assert.deepEqual(f.calls.map(c => c.suffix), dirty ? [] : ['/reviews', '/merge'])
  }
})

test('审核中更换提交或转为草稿时不合并', async () => {
  for (const stage of [2, 3]) {
    const f = fixture()
    let reads = 0
    const api = (suffix, ...args) => {
      const result = f.api(suffix, ...args)
      if (suffix === '' && ++reads === stage) {
        if (stage === 2) result.head.sha = 'changed'
        else result.draft = true
      }
      return result
    }
    assert.match(await review(api, f.repo), /重新核对/)
    assert.deepEqual(f.calls.map(c => c.suffix), stage === 2 ? [] : ['/reviews'])
  }
})

test('投稿基准不变但主分支在审批中前进时重新核对', async () => {
  const f = fixture(true)
  let reads = 0
  const repo = (suffix, ...args) => {
    const result = f.repo(suffix, ...args)
    if (suffix === '/branches/main' && ++reads > 1) result.commit.sha = 'newer'
    return result
  }
  assert.match(await review(f.api, repo), /重新核对/)
  assert.deepEqual(f.calls.map(c => c.suffix), ['/reviews'])
})

function review(api, repo) {
  return runReview(api, repo, async () => [])
}

test('发行包无效时撤销既有审批、留言并阻止正常及并发合并', async () => {
  for (const dirty of [true, false]) {
    const f = fixture(dirty)
    f.reviews.push({ user: { login: 'github-actions[bot]' }, state: 'APPROVED',
      body: '<!-- aurabot-registry-review -->', id: 12, commit_id: 'head' })
    const repo = (path, method, body) => method === 'pages' ? [] : f.repo(path, method, body)
    await assert.rejects(runReview(f.api, repo, async () => ['HTTP 404']), /完整性/)
    assert.deepEqual(f.calls.map(c => c.suffix), ['/reviews/12/dismissals', '/issues/' + f.pr.number + '/comments'])
  }
})

test('核对已登记来源时发生异常，撤回旧审批且不把异常细节发到 PR', async t => {
  t.mock.method(console, 'error', () => {})
  const f = fixture()
  f.reviews.push({ user: { login: 'github-actions[bot]' }, state: 'APPROVED',
    body: '<!-- aurabot-registry-review -->', id: 13, commit_id: 'head' })
  const repo = (path, method, body) => method === 'pages' ? [] : f.repo(path, method, body)
  await assert.rejects(runReview(f.api, repo, async () => { throw Error('internal details') }), /完整性/)
  assert.deepEqual(f.calls.map(c => c.suffix), ['/reviews/13/dismissals', '/issues/9/comments'])
  assert.match(f.calls[1].body.body, /已登记的来源/)
  assert.doesNotMatch(f.calls[1].body.body, /internal details/)
})
