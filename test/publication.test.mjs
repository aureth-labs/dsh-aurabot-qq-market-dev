import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { buildMarket } from '../lib/build.js'
import { buildPersonas } from '../lib/personas.js'
import { buildScripts } from '../lib/scripts.js'

const cli = fileURLToPath(new URL('../lib/index.js', import.meta.url))
const fixtures = fileURLToPath(new URL('./fixtures/', import.meta.url))

test('发布索引时跳过有问题的条目，继续发布后续插件及其 ZIP', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'market-publication-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  const manifest = JSON.parse(await readFile(join(fixtures, 'good.json'), 'utf8'))
  const archive = await readFile(join(fixtures, 'ping-beta1.zip'))
  const sha256 = createHash('sha256').update(archive).digest('hex')
  manifest.name = 'ping'
  manifest.version = '2.0.0-beta.1'
  manifest.aurabot.artifact = {
    url: 'https://example.com/ping-beta1.zip',
    size: archive.length,
    sha256,
  }
  const broken = structuredClone(manifest)
  delete broken.aurabot.category
  await writeFile(join(cwd, 'missing-category.json'), JSON.stringify(broken))
  await writeFile(join(cwd, 'ping.json'), JSON.stringify(manifest))
  const sources = ['missing-category.json', 'ping.json'].map((url) =>
    JSON.stringify({ owner: 'tester', url }),
  )
  await mkdir(join(cwd, 'data', 'registry'), { recursive: true })
  await writeFile(join(cwd, 'data/registry/registry.jsonl'), ['{invalid', ...sources].join('\n'))

  const raw =
    '---\nname: 海风\ndescription: 旅行者 <script>demo()</script>\ntags: [旅行]\n---\n\nThis body stays in the author repository.\n'
  const source = 'https://github.com/tester/cards/blob/' + 'a'.repeat(40) + '/seabreeze.md'
  const rawUrl = source.replace('github.com', 'raw.githubusercontent.com').replace('/blob/', '/')
  const mock = join(cwd, 'mock-github.mjs')
  await writeFile(
    mock,
    'globalThis.fetch = async url => { if (url !== ' +
      JSON.stringify(rawUrl) +
      ') throw Error("unexpected request"); return new Response(' +
      JSON.stringify(raw) +
      ') }',
  )
  const run = (...flags) =>
    spawnSync(
      process.execPath,
      ['--import', pathToFileURL(mock).href, cli, 'build', '--artifact-dir', fixtures, ...flags],
      { cwd, encoding: 'utf8' },
    )
  await writeFile(join(cwd, 'data/registry/personas.jsonl'), JSON.stringify(source))
  const publish = run()
  assert.equal(publish.status, 0, publish.stderr)
  assert.equal(publish.stderr, '')
  assert.match(publish.stdout, /收录 1 个，跳过 2 个/)
  const output = join(cwd, 'dist')
  const { entries, personas, generatedAt } = JSON.parse(await readFile(join(output, 'market.json'), 'utf8'))
  const digest = createHash('sha256').update(raw).digest('hex')
  assert.deepEqual(personas, [
    {
      id: 'seabreeze',
      updatedAt: generatedAt,
      name: '海风',
      source,
      rawUrl,
      description: '旅行者 <script>demo()</script>',
      tags: ['旅行'],
      characterCount: 'Thisbodystaysintheauthorrepository.'.length,
      size: Buffer.byteLength(raw),
      sha256: digest,
    },
  ])
  await assert.rejects(readFile(join(output, 'artifacts', digest + '.md')), { code: 'ENOENT' })
  assert.doesNotMatch(await readFile(join(output, 'index.html'), 'utf8'), /This body stays/)
  assert.match(
    await readFile(join(output, 'index.html'), 'utf8'),
    /&lt;script&gt;demo\(\)&lt;\/script&gt;/,
  )
  assert.deepEqual(
    entries.map(({ id, version }) => [id, version]),
    [['tester/ping', manifest.version]],
  )
  assert.deepEqual(await readFile(join(output, entries[0].artifact.mirror)), archive)
  for (const name of ['report.md', 'index.html']) {
    const report = await readFile(join(output, name), 'utf8')
    assert.match(report, /missing-category\.json/)
    assert.match(report, /aurabot\.category/)
    assert.match(report, /第 1 行/)
  }
  assert.equal(run('--strict').status, 1)

  const rebuilt = JSON.parse(await readFile(join(output, 'market.json'), 'utf8'))
  assert.equal(rebuilt.personas[0].updatedAt, generatedAt)
  assert.equal(rebuilt.entries[0].updatedAt, entries[0].updatedAt)
  assert.notEqual(rebuilt.generatedAt, entries[0].updatedAt)

  const target = join(output, entries[0].artifact.mirror)
  await rm(target)
  await mkdir(target)
  assert.notEqual(run().status, 0)
})

test('重复的 scoped 包只在索引中出现一次，跳过清单指向重复来源', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'market-duplicate-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const manifest = JSON.parse(await readFile(join(fixtures, 'good.json'), 'utf8'))
  manifest.name = '@tester/playmusic'
  const sources = ['first.json', 'second.json'].map((name) => ({
    url: join(dir, name),
    owner: 'tester',
  }))
  for (const { url } of sources) await writeFile(url, JSON.stringify(manifest))
  const { index, failures } = await buildMarket(sources)
  assert.deepEqual(
    index.entries.map((entry) => entry.source),
    [sources[0].url],
  )
  assert.deepEqual(
    failures.map((entry) => entry.source),
    [sources[1].url],
  )
})

test('插件升级时可先构建 ZIP，同版本与打包后的清单必须有完整产物', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'market-upgrade-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  const file = join(cwd, 'modules', 'playmusic', 'package.json')
  await mkdir(join(cwd, 'modules', 'playmusic'), { recursive: true })
  await mkdir(join(cwd, '.aurabot'))
  const pkg = JSON.parse(await readFile(join(fixtures, 'good.json'), 'utf8'))
  const asset = pkg.aurabot.artifact
  delete pkg.aurabot.artifact
  await writeFile(file, JSON.stringify(pkg))
  const validate = (...args) =>
    spawnSync(
      process.execPath,
      [fileURLToPath(new URL('../scripts/validate-release.mjs', import.meta.url)), ...args],
      { cwd, encoding: 'utf8', env: { ...process.env, GITHUB_REPOSITORY_OWNER: 'tester' } },
    )
  const record = (version, artifact) =>
    writeFile(
      join(cwd, '.aurabot', 'versions.json'),
      JSON.stringify({ [pkg.name]: { version, artifact } }),
    )
  await record('0.9.0', asset)
  assert.equal(validate().status, 0)
  assert.match(validate('--packed', file).stderr, /versions.json/)
  await record(pkg.version, { ...asset, sha256: 'invalid' })
  assert.match(validate().stderr, /artifact.sha256/)
  await record(pkg.version, asset)
  const packed = validate('--packed', file)
  assert.equal(packed.status, 0, packed.stderr)
  const { index } = await buildMarket([{ owner: 'tester', url: file }])
  assert.deepEqual(index.entries[0].artifact, asset)
})

test('同一仓库的清单与发布记录共用同一提交，保留原收录链接', async (t) => {
  const sha = 'a'.repeat(40)
  const base = 'https://raw.githubusercontent.com/tester/demo/' + sha
  const calls = []
  const pkg = JSON.parse(await readFile(join(fixtures, 'good.json'), 'utf8'))
  const artifact = pkg.aurabot.artifact
  delete pkg.aurabot.artifact
  const names = ['first', 'second']
  const ledger = Object.fromEntries(names.map((name) => [name, { version: pkg.version, artifact }]))
  t.mock.method(globalThis, 'fetch', async (url) => {
    calls.push(url)
    if (url === 'https://api.github.com/repos/tester/demo/commits/release%2Fnext')
      return new Response(sha)
    if (url === base + '/.aurabot/versions.json') return Response.json(ledger)
    const name = names.find((name) => url === base + '/modules/' + name + '/package.json')
    return name ? Response.json({ ...pkg, name }) : new Response(null, { status: 404 })
  })
  const sources = names.map((name) => ({
    url: 'https://github.com/tester/demo/blob/release/next/modules/' + name + '/package.json',
  }))
  const { failures, index } = await buildMarket(sources)
  assert.deepEqual(failures, [])
  assert.deepEqual(
    index.entries.map((entry) => entry.source),
    sources.map((source) => source.url),
  )
  assert.equal(calls.length, 4)
})

test('中文文件名可直接投稿，缺省简介不会截取正文，坏链接单独记入报告', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'persona-links-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'personas.jsonl')
  const branch = 'a'.repeat(40)
  const source = 'https://github.com/tester/cards/blob/' + branch + '/海风.md'
  await writeFile(file, [source, 'https://example.org/not-a-github-card.md'].join('\n'))
  t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(
      decodeURI(url),
      source.replace('github.com', 'raw.githubusercontent.com').replace('/blob/', '/'),
    )
    return new Response('# 正文标题\n\n这段文字只属于正文。')
  })
  const failures = []
  const [card] = await buildPersonas(file, failures)
  assert.equal(card.name, '海风')
  assert.match(card.id, /^card-[a-f0-9]{16}$/)
  assert.equal(card.description, '')
  assert.equal(failures.length, 1)
  assert.match(failures[0].reason, /第 2 行/)
})

test('自定义来源只保存在人格原文和脚本普通注释中，不写入索引展示字段', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'source-notes-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const registry = join(dir, 'index.jsonl')
  const url = 'https://github.com/sample/cards/blob/' + 'b'.repeat(40) + '/sample'
  const note = 'hidden-credit'
  const md = [
    '---',
    'name: 小鱼',
    'authority: ' + note,
    'upstream:',
    '  name: ' + note,
    '  referenceImages: ["https://example.org/' + note + '.png"]',
    '---',
    '正 文\r\n　🐋',
  ].join('\n')
  const js =
    '// 署名：' +
    note +
    '\n// 上游：https://example.org/' +
    note +
    '\nexport const name = "示例"\nexport function apply() {}'
  t.mock.method(
    globalThis,
    'fetch',
    async (address) => new Response(address.endsWith('.md') ? md : js),
  )
  await writeFile(registry, url + '.md')
  const [card] = await buildPersonas(registry)
  await writeFile(registry, url + '.js')
  const [script] = await buildScripts(registry)
  assert.equal(card.name, '小鱼')
  assert.equal(card.characterCount, 3)
  assert.equal(script.name, '示例')
  assert.equal(script.author, 'sample')
  assert.doesNotMatch(JSON.stringify([card, script]), /hidden-credit/)
  assert.equal(card.sha256, createHash('sha256').update(md).digest('hex'))
  assert.equal(script.sha256, createHash('sha256').update(js).digest('hex'))
})
