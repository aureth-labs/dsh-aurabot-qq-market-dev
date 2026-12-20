import test from 'node:test'
import assert from 'node:assert/strict'
import { eligible, review } from '../.github/scripts/registry-review.mjs'

const entry = (name) => ({
  filename: 'data/registry/' + name + '.jsonl',
  status: 'modified',
  additions: 1,
  deletions: 0,
  patch: '@@ -1 +1,2 @@\n "existing"\n+"new"',
})
const files = ['registry', 'scripts', 'personas'].map(entry)
const pr = {
  state: 'open',
  draft: false,
  base: { ref: 'main', sha: 'base' },
  head: { sha: 'head' },
  additions: 1,
  deletions: 0,
  changed_files: 1,
}

test('三张收录表任意非空组合都能审批', () => {
  for (let mask = 1; mask < 8; mask++) {
    const subset = files.filter((_, i) => mask & (1 << i))
    assert.ok(eligible({ ...pr, changed_files: subset.length, additions: subset.length }, subset))
  }
})

test('拒绝混入其他路径、未列全、改名、整文件删除、二进制或截断补丁', () => {
  for (const change of [
    { filename: 'README.md' },
    { filename: 'data/registry/test.jsonl' },
    { status: 'renamed' },
    { status: 'removed' },
    { patch: undefined },
    { patch: '@@' },
  ]) {
    assert.ok(
      !eligible({ ...pr, changed_files: 2, additions: 2 }, [files[0], { ...files[1], ...change }]),
    )
  }
  assert.ok(!eligible({ ...pr, changed_files: 2 }, [files[0]]))
  assert.ok(!eligible({ ...pr, draft: true }, [files[0]]))
  assert.ok(!eligible({ ...pr, base: { ref: 'release' } }, [files[0]]))
})

test('增删行跨文件合计，单行大改动单独限制字节数', () => {
  const remove = (n) => ({ ...files[1], additions: 0, deletions: n, patch: '-old\n'.repeat(n) })
  for (const n of [19, 20]) {
    assert.equal(
      eligible({ ...pr, changed_files: 2, deletions: n }, [files[0], remove(n)]),
      n === 19,
    )
  }
  assert.ok(!eligible(pr, [{ ...files[0], patch: '+' + '字'.repeat(3000) }]))
})

test('审批绑定提交，重复执行不重复审批，后续混入代码只撤销自己留下的审批', () => {
  const calls = []
  const reviews = []
  const api = (path, method, body) => {
    if (body) return calls.push({ path, method, body })
    if (path === '/reviews') return reviews
    if (path === '/files') return [files[0]]
    return pr
  }
  review(api)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].body.event, 'APPROVE')
  assert.equal(calls[0].body.commit_id, pr.head.sha)
  const approval = {
    id: 1,
    user: { login: 'github-actions[bot]' },
    state: 'APPROVED',
    ...calls[0].body,
  }
  reviews.push(
    approval,
    { ...approval, id: 2, user: { login: 'maintainer' } },
    { ...approval, id: 3, body: 'other' },
  )
  review(api)
  assert.equal(calls.length, 1)
  review((path, ...args) => (path === '/files' ? [entry('other')] : api(path, ...args)))
  assert.equal(calls.length, 2)
  assert.equal(calls[1].path, '/reviews/1/dismissals')
})

test('检查过程中换了提交，不对新提交沿用旧结论', () => {
  let read = false
  review((path, method, body) => {
    assert.ok(!body)
    if (path === '/reviews') return []
    if (path === '/files') return [files[0]]
    if (read) return { ...pr, head: { sha: 'new' } }
    read = true
    return pr
  })
})
