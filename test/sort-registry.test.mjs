import assert from 'node:assert/strict'
import test from 'node:test'
import { sortRegistry } from '../scripts/sort-registry.mjs'
import { appendOnly } from '../.github/scripts/registry-policy.mjs'

const link = (owner, path) => JSON.stringify('https://github.com/' + owner + '/' + path)
const plugin = (owner, name, ref = 'main') => link(owner, 'repo/blob/' + ref + '/data/modules/' + name + '/package.json')
const lines = rows => rows.join('\n') + '\n'

test('先比较作者首字母，再比较项目首字母，最后比较完整名称，不区分大小写', () => {
  const expected = [
    plugin('adam', 'Alpha'),
    plugin('Azure', 'aardvark'),
    plugin('Adam', 'banana'),
    plugin('Adam', 'Bravo'),
    plugin('Bob', 'alpha'),
  ]
  const mixed = [expected[3], expected[4], expected[2], expected[0], expected[1]]
  assert.equal(sortRegistry(lines(mixed)), lines(expected))
  assert.equal(sortRegistry(lines(expected)), lines(expected))
})

test('根目录插件使用仓库名，多插件仓库按模块名，支持带斜杠的分支', () => {
  const expected = [
    link('test', 'amber/blob/main/package.json'),
    plugin('test', 'banana', 'feature/new'),
    plugin('test', 'candy'),
    link('test', 'zebra/blob/main/package.json'),
  ]
  assert.equal(sortRegistry(lines([...expected].reverse())), lines(expected))
})

test('脚本和人格依据文件名称排序，保留原始链接、注释、空行、重复行和换行风格', () => {
  const x = link('owner', 'demo/blob/main/a/xiaohui.md')
  const a = '  ' + link('owner', 'demo/blob/main/z/%61lice.md') + ' '
  assert.equal(sortRegistry('\uFEFF' + x + '\r\n# note\r\n\r\n' + a + '\r\n' + x),
    '\uFEFF' + a + '\r\n# note\r\n\r\n' + x + '\r\n' + x)
  const script = '"https://raw.githubusercontent.com/owner/demo/main/scripts/Bravo.mjs"'
  const object = JSON.stringify({ url: 'https://github.com/owner/demo/blob/main/data/scripts/alpha.js', id: 'zzz' })
  assert.equal(sortRegistry(lines([script, object])), lines([object, script]))
  assert.equal(sortRegistry(''), '')
  assert.throws(() => sortRegistry('# test\n"bad-url"', 'scripts.jsonl'), /scripts.jsonl:2/)
})

test('并发投稿可插入任意位置，main 自动排序后仍仅合并新增链接', () => {
  const a = plugin('abc', 'a')
  const b = plugin('abc', 'b')
  const c = plugin('abc', 'c')
  const d = plugin('abc', 'd')
  const old = lines([c, a])
  const current = sortRegistry(lines([c, a, d]))
  for (const rows of [[b, c, a], [c, b, a], [c, a, b]]) {
    const merged = appendOnly(old, current, lines(rows), [b])
    assert.equal(merged, current + b + '\n')
    assert.equal(sortRegistry(merged), lines([a, b, c, d]))
  }
  // PR 不能借新增链接删除、重排或替换旧行，main 也不能已删除旧行。
  for (const rows of [[a, b, c], [c, b], [c, b, d], [b, b, a]]) {
    assert.equal(appendOnly(old, current, lines(rows), [b]), undefined)
  }
  assert.equal(appendOnly(old, lines([a, d]), lines([c, b, a]), [b]), undefined)
  assert.equal(appendOnly(old, lines([a, b, c]), lines([c, b, a]), [b]), undefined)
})
