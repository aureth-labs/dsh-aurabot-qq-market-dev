import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { buildMarket } from '../lib/build.js'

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
    url: 'https://example.com/ping-beta1.zip', size: archive.length, sha256,
  }
  const broken = structuredClone(manifest)
  delete broken.aurabot.category
  await writeFile(join(cwd, 'missing-category.json'), JSON.stringify(broken))
  await writeFile(join(cwd, 'ping.json'), JSON.stringify(manifest))
  const sources = ['missing-category.json', 'ping.json'].map(url => JSON.stringify({ owner: 'tester', url }))
  await writeFile(join(cwd, 'registry.jsonl'), ['{invalid', ...sources].join('\n'))

  const run = (...flags) => spawnSync(process.execPath, [cli, 'build', '--artifact-dir', fixtures, ...flags], { cwd, encoding: 'utf8' })
  const raw = '---\nname: 海风\ntags: [旅行]\n---\n\n海边的旅行者 <script>demo()</script>\n'
  await mkdir(join(cwd, 'personas'))
  await writeFile(join(cwd, 'personas', 'seabreeze.md'), raw)
  const publish = run()
  assert.equal(publish.status, 0, publish.stderr)
  assert.equal(publish.stderr, '')
  assert.match(publish.stdout, /收录 1 个，跳过 2 个/)
  const output = join(cwd, 'dist')
  const { entries, personas } = JSON.parse(await readFile(join(output, 'market.json'), 'utf8'))
  const digest = createHash('sha256').update(raw).digest('hex')
  assert.deepEqual(personas, [{ id: 'seabreeze', name: '海风', description: '海边的旅行者 <script>demo()</script>', tags: ['旅行'], size: Buffer.byteLength(raw), sha256: digest }])
  assert.equal(await readFile(join(output, 'artifacts', digest + '.md'), 'utf8'), raw)
  assert.match(await readFile(join(output, 'index.html'), 'utf8'), /&lt;script&gt;demo\(\)&lt;&#x2F;script&gt;/)
  assert.deepEqual(entries.map(({ id, version }) => [id, version]), [['tester/ping', manifest.version]])
  assert.deepEqual(await readFile(join(output, entries[0].artifact.mirror)), archive)
  for (const name of ['report.md', 'index.html']) {
    const report = await readFile(join(output, name), 'utf8')
    assert.match(report, /missing-category\.json/)
    assert.match(report, /aurabot\.category/)
    assert.match(report, /第 1 行/)
  }
  assert.equal(run('--strict').status, 1)
  const snapshot = join(cwd, 'downloads.json')
  const downloadUrl = 'https://github.com/tester/market/releases/download/market-latest/persona-seabreeze.' + digest + '.md'
  await writeFile(snapshot, JSON.stringify([{ id: 'seabreeze', sha256: digest, downloadUrl, downloads: 0 }]))
  assert.equal(run('--persona-downloads', snapshot).status, 0)
  const indexed = JSON.parse(await readFile(join(output, 'market.json'), 'utf8')).personas[0]
  assert.equal(indexed.downloadUrl, downloadUrl)
  assert.equal(indexed.downloads, 0)
  const page = await readFile(join(output, 'index.html'), 'utf8')
  assert.match(page, /下载 0 次/)
  assert.match(page, /href="#personas\/seabreeze"/)

  // 模拟镜像目录不可写入目标 ZIP。发布端的故障应让任务失败。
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
  const sources = ['first.json', 'second.json'].map(name => ({ url: join(dir, name), owner: 'tester' }))
  for (const { url } of sources) await writeFile(url, JSON.stringify(manifest))
  const { index, failures } = await buildMarket(sources)
  assert.deepEqual(index.entries.map(entry => entry.source), [sources[0].url])
  assert.deepEqual(failures.map(entry => entry.source), [sources[1].url])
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
  const validate = (...args) => spawnSync(process.execPath, [
    fileURLToPath(new URL('../scripts/validate-release.mjs', import.meta.url)), ...args,
  ], { cwd, encoding: 'utf8', env: { ...process.env, GITHUB_REPOSITORY_OWNER: 'tester' } })
  const record = (version, artifact) => writeFile(join(cwd, '.aurabot', 'versions.json'), JSON.stringify({ [pkg.name]: { version, artifact } }))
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
  const ledger = Object.fromEntries(names.map(name => [name, { version: pkg.version, artifact }]))
  t.mock.method(globalThis, 'fetch', async url => {
    calls.push(url)
    if (url === 'https://api.github.com/repos/tester/demo/commits/release%2Fnext') return new Response(sha)
    if (url === base + '/.aurabot/versions.json') return Response.json(ledger)
    const name = names.find(name => url === base + '/modules/' + name + '/package.json')
    return name ? Response.json({ ...pkg, name }) : new Response(null, { status: 404 })
  })
  const sources = names.map(name => ({ url: 'https://github.com/tester/demo/blob/release/next/modules/' + name + '/package.json' }))
  const { failures, index } = await buildMarket(sources)
  assert.deepEqual(failures, [])
  assert.deepEqual(index.entries.map(entry => entry.source), sources.map(source => source.url))
  assert.equal(calls.length, 4)
})
