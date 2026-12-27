import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { asRawView, buildMarket } from '../lib/build.js'
import { parseRegistry } from '../lib/registry.js'
import { ownerFromSource, qualify, validateArtifact, validateManifest } from '../lib/validate.js'

const fixture = (name) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url))
const read = (name) => JSON.parse(readFileSync(fixture(name), 'utf8'))
const source = (name, owner) => ({ url: fixture(name), ...(owner ? { owner } : {}) })

test('合法清单通过：name 只写包名本身', () => {
  const result = validateManifest(read('good.json'))
  assert.deepEqual(result.errors, [])
  assert.equal(result.manifest.name, 'playmusic')
  assert.equal(result.manifest.aurabot.category, 'social')
})

test('GitHub 插件依赖允许仓库和清单文件，拒绝重复、非 GitHub 和错误路径', () => {
  const pkg = read('good.json')
  const repo = 'https://github.com/author/collection'
  const file = repo + '/blob/main/data/modules/search/package.json'
  const links = [repo, file]
  pkg.aurabot.requiredPlugins = links
  assert.deepEqual(validateManifest(pkg).manifest.aurabot.requiredPlugins, links)
  for (const invalid of [repo, [repo, repo], [repo + '/issues'], ['https://example.org/a/b'], [file + '?token=123']]) {
    pkg.aurabot.requiredPlugins = invalid
    assert.match(validateManifest(pkg).errors.join(' '), /aurabot.requiredPlugins/)
  }
})

test('市场只接受 API 3，未写 platforms 时按全平台收录', async () => {
  for (const api of [1, 2, 4]) {
    const pkg = read('good.json')
    pkg.aurabot.api = api
    assert.ok(validateManifest(pkg).errors.some((error) => error.includes('aurabot.api')))
  }
  const { index } = await buildMarket([source('good.json', 'someone')])
  assert.deepEqual(index.entries[0].platforms, ['*'])
})

test('服务与普通插件可共用业务分类，清单拒绝未知的模块类型', () => {
  const pkg = read('good.json')
  pkg.aurabot.kind = 'service'
  assert.equal(validateManifest(pkg).manifest.aurabot.kind, 'service')
  pkg.aurabot.kind = 'unknown'
  assert.match(validateManifest(pkg).errors.join(' '), /aurabot.kind/)
})

test('缺 aurabot 段直接报错', () => {
  const { errors } = validateManifest({ name: 'playmusic', version: '1.0.0', type: 'module' })
  assert.equal(errors.length, 1)
  assert.match(errors[0], /aurabot/)
})

test('分类必须是枚举里的一个', () => {
  const { errors } = validateManifest(read('bad-category.json'))
  assert.ok(errors.some((e) => e.includes('aurabot.category')))
})

test('产物必须是 https 的 zip + 合法 sha256 + 正整数大小', () => {
  const artifact = read('bad-artifact.json').aurabot.artifact
  for (const field of ['url', 'sha256', 'size']) {
    assert.throws(() => validateArtifact(artifact), new RegExp('artifact\\.' + field))
  }
})

test('name 接受 npm scope；拒绝无 @ 的前缀和非法名称', () => {
  assert.deepEqual(
    validateManifest({ ...read('good.json'), name: '@shangxueink/playmusic' }).errors,
    [],
  )
  for (const bad of ['shangxueink/playmusic', '@bad//playmusic', 'PlayMusic']) {
    const { errors } = validateManifest({ ...read('good.json'), name: bad })
    assert.ok(
      errors.some((e) => e.includes('name')),
      `${bad} 应该被拒`,
    )
  }
})

test('owner 取自收录地址：raw / blob / jsDelivr 都认', () => {
  assert.equal(
    ownerFromSource('https://raw.githubusercontent.com/shangxueink/r/main/a/package.json'),
    'shangxueink',
  )
  assert.equal(ownerFromSource('https://github.com/Another/r/blob/main/a/package.json'), 'another')
  assert.equal(
    ownerFromSource('https://cdn.jsdelivr.net/gh/SomeOne/r@main/a/package.json'),
    'someone',
  )
  assert.equal(ownerFromSource('https://example.com/a.json'), null)
  assert.equal(ownerFromSource('https://example.com/a.json', 'Local-Bot'), 'local-bot')
})

test('id 由市场拼成 owner/name', () => {
  assert.equal(qualify('shangxueink', 'playmusic'), 'shangxueink/playmusic')
})

test('没写 panel 时套默认 ./dist/panel.js', async () => {
  const { index } = await buildMarket([source('good.json', 'shangxueink')])
  assert.equal(index.entries[0].panel, './dist/panel.js')
  assert.equal(index.entries[0].id, 'shangxueink/playmusic')
})

test('同一 owner 下重名：按来源排序，后来者加 -2', async () => {
  const { index, failures, renamed } = await buildMarket([
    source('good.json', 'shangxueink'),
    source('good.json', 'shangxueink'),
  ])
  assert.equal(failures.length, 0)
  assert.deepEqual(index.entries.map((e) => e.id).sort(), [
    'shangxueink/playmusic',
    'shangxueink/playmusic-2',
  ])
  assert.equal(renamed.length, 1)
})

test('同名不同 owner 可以共存', async () => {
  const { index } = await buildMarket([
    source('good.json', 'shangxueink'),
    source('same-name.json', 'another'),
  ])
  assert.equal(index.entries.length, 2)
  assert.deepEqual(index.entries.map((e) => e.id).sort(), [
    'another/playmusic',
    'shangxueink/playmusic',
  ])
})

test('地址里看不出 owner 又没写 owner：跳过并说明', async () => {
  const { index, failures } = await buildMarket([source('good.json')])
  assert.equal(index.entries.length, 0)
  assert.match(failures[0].reason, /owner/)
})

test('读不到来源：记失败，不影响其它条目', async () => {
  const { index, failures } = await buildMarket([
    source('nope.json', 'shangxueink'),
    source('good.json', 'shangxueink'),
  ])
  assert.equal(index.entries.length, 1)
  assert.equal(failures.length, 1)
})

test('registry.jsonl：一行一个 URL，跳过空行、注释和重复', () => {
  const text = [
    '# 收录表',
    'https://github.com/a/r/blob/main/modules/x/package.json',
    '',
    '  https://github.com/b/r/blob/main/modules/y/package.json  ',
    'https://github.com/a/r/blob/main/modules/x/package.json',
  ].join('\n')
  const { sources, errors } = parseRegistry(text)
  assert.deepEqual(errors, [])
  assert.equal(sources.length, 2)
  assert.equal(sources[0].url, 'https://github.com/a/r/blob/main/modules/x/package.json')
})

test('registry.jsonl 也认带引号的 JSON 字符串行', () => {
  const { sources } = parseRegistry('"https://github.com/a/r/blob/main/x/package.json"')
  assert.equal(sources.length, 1)
})

test('blob 链接请求原始清单，链接本身不改', () => {
  assert.equal(
    asRawView(
      'https://github.com/shangxueink/dsh-aurabot-qq-plugins-template/blob/main/modules/ping/package.json',
    ),
    'https://raw.githubusercontent.com/shangxueink/dsh-aurabot-qq-plugins-template/main/modules/ping/package.json',
  )
  assert.equal(
    asRawView('https://raw.githubusercontent.com/a/r/main/x.json'),
    'https://raw.githubusercontent.com/a/r/main/x.json',
  )
  assert.equal(asRawView('test/fixtures/good.json'), 'test/fixtures/good.json')
})

test('索引版本必须与发行包根清单一致，即使发行包哈希正确', async () => {
  const { verifyManifest } = await import('../lib/artifacts.js')
  const { readFile } = await import('node:fs/promises')
  const bytes = await readFile(new URL('./fixtures/ping-beta1.zip', import.meta.url))
  await verifyManifest(bytes, { name: 'ping', version: '2.0.0-beta.1', api: 3 })
  await assert.rejects(
    verifyManifest(bytes, { name: 'ping', version: '2.0.0-beta.2', api: 3 }),
    /ping@2.0.0-beta.1.*ping@2.0.0-beta.2/,
  )
})

test('插件更新时间沿用同一版本的记录，缺失或版本变化时取本次构建时间', async () => {
  const sources = [source('good.json', 'someone')]
  const { index: first } = await buildMarket(sources)
  const entry = first.entries[0]
  assert.equal(entry.updatedAt, first.generatedAt)
  const old = '2025-01-01T00:00:00.000Z'
  for (const [previous, preserve] of [
    [{ ...entry, updatedAt: old }, true],
    [{ ...entry, updatedAt: old, artifact: { ...entry.artifact, sha256: '0'.repeat(64) } }, false],
    [{ ...entry, version: '0.9.0', updatedAt: old }, false],
    [{ ...entry, updatedAt: undefined }, false],
    [{ ...entry, updatedAt: 'invalid' }, false],
  ]) {
    const { index } = await buildMarket(sources, { previous: [previous] })
    assert.equal(index.entries[0].updatedAt, preserve ? old : index.generatedAt)
    const next = await buildMarket(sources, { previous: index.entries })
    assert.equal(next.index.entries[0].updatedAt, index.entries[0].updatedAt)
  }
})

test('系统提示词单独分类', () => {
  const pkg = read('good.json')
  pkg.aurabot.category = 'prompt'
  assert.deepEqual(validateManifest(pkg).errors, [])
})
