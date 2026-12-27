import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, writeFile, rm, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { publishBatch } from '../.github/scripts/publish.mjs'
import { checkSubmission } from '../.github/scripts/registry-integrity.mjs'
import { buildMarket } from '../lib/build.js'
import { mirrorArtifacts } from '../lib/artifacts.js'
import { protectBuild } from '../lib/protection.js'
import { renderLanding } from '../lib/landing.js'

const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const archive = await readFile(new URL('fixtures/ping-beta1.zip', import.meta.url))
const pkg = JSON.parse(await readFile(new URL('fixtures/good.json', import.meta.url)))
pkg.name = 'ping'
pkg.version = '2.0.0-beta.1'
pkg.aurabot.artifact = { url: 'https://github.com/user/demo/releases/download/one/ping.zip',
  size: archive.length, sha256: digest(archive) }
const source = 'https://github.com/user/demo/blob/' + 'a'.repeat(40) + '/modules/ping/package.json'
const registry = { entries: new Set([source]), scripts: new Set(), personas: new Set() }

test('临时失败重试，校验旧 ZIP 并保留；损坏镜像、404、校验不符和主动下架不能复活', async t => {
  const root = await mkdtemp(join(tmpdir(), 'market-recovery-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const out = join(root, 'next')
  let status = 200
  let downloads = 0
  t.mock.method(globalThis, 'fetch', async path => {
    if (path.endsWith('package.json')) return Response.json(pkg)
    downloads++
    return new Response(status === 201 ? Buffer.from('bad') : archive, { status })
  })
  const first = await buildMarket([{ url: source }])
  await mirrorArtifacts(first, root)
  const old = first.index.entries[0]
  async function run(code) {
    status = code
    downloads = 0
    const result = await buildMarket([{ url: source }])
    await mirrorArtifacts(result, out)
    await protectBuild(result, first.index, root, out, registry, new Set())
    return result
  }
  const recovered = await run(503)
  assert.equal(downloads, 3)
  assert.equal(recovered.failures[0].recovered, true)
  assert.deepEqual(recovered.index.entries, [old])
  assert.deepEqual(await readFile(join(out, old.artifact.mirror)), archive)
  assert.deepEqual(recovered.blocked, [])
  for (const code of [404, 201]) {
    const result = await run(code)
    assert.equal(downloads, 1)
    assert.ok(result.blocked.length)
    assert.equal(result.index.entries.length, 0)
  }
  await writeFile(join(root, old.artifact.mirror), Buffer.alloc(archive.length))
  assert.match((await run(503)).failures[0].reason, /旧镜像摘要/)
  const delisted = await buildMarket([])
  await protectBuild(delisted, first.index, root, out, { ...registry, entries: new Set() }, new Set())
  assert.deepEqual(delisted.removed, ['插件 · user/ping'])
  assert.equal(delisted.index.entries.length, 0)
})

test('新增条目不能掩盖 20% 的旧条目丢失，报告带阻止原因和建议', async () => {
  const result = await buildMarket([])
  const rows = Array.from({ length: 5 }, (_, i) => ({ id: String(i), source: 'url' + i, name: '测试' }))
  result.index.personas = [...rows.slice(1), { id: 'other', source: 'url6', name: '新增' }]
  result.failures.push({ source: 'url0', kind: '人格', reason: 'HTTP 404' })
  await protectBuild(result, { entries: [], personas: rows }, '.', '.',
    { ...registry, personas: new Set(rows.map(r => r.source)) }, new Set())
  assert.match(result.blocked.join(), /20%/)
  assert.match(renderLanding(result, true), /已阻止发布/)
  assert.match(renderLanding(result, true), /检查收录分支/)
})

test('登记中的脚本仅复用哈希匹配的镜像，人格保留已固定提交的元数据', async t => {
  const root = await mkdtemp(join(tmpdir(), 'market-files-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const out = join(root, 'next')
  await mkdir(join(root, 'artifacts'))
  await mkdir(join(out, 'artifacts'), { recursive: true })
  const file = Buffer.from('export function apply() {}')
  const script = { id: 'ping', source: 'ping.js', size: file.length, sha256: digest(file), mirror: 'artifacts/' + digest(file) + '.js' }
  const persona = { id: 'alice', source: 'alice.md', size: 20, sha256: '1'.repeat(64), rawUrl: 'https://raw.githubusercontent.com/u/r/' + 'a'.repeat(40) + '/alice.md' }
  await writeFile(join(root, script.mirror), file)
  const result = await buildMarket([])
  result.index.personas = []
  result.index.scripts = []
  result.failures = [ { source: script.source, transient: true, kind: '脚本' }, { source: persona.source, transient: true, kind: '人格' }]
  await protectBuild(result, { entries: [], scripts: [script], personas: [persona] }, root, out,
    { entries: new Set(), scripts: new Set([script.source]), personas: new Set([persona.source]) }, new Set())
  assert.deepEqual(await readFile(join(out, script.mirror)), file)
  assert.deepEqual(result.index.personas, [persona])
  assert.deepEqual(result.blocked, [])
})

test('自动审核同时对照主分支中的插件、脚本和自定义人格 ID', async t => {
  t.mock.method(globalThis, 'fetch', async path => {
    if (path.endsWith('package.json')) return Response.json(pkg)
    if (/\.m?js$/.test(path)) return new Response('export function apply() {}')
    if (path.endsWith('.md')) return new Response('角色描述')
    return new Response(archive)
  })
  const base = 'https://github.com/example/demo/blob/' + 'b'.repeat(40)
  for (const [name, previous, added] of [
    ['registry', source.replace('demo/', 'other/'), source],
    ['scripts', base + '/ping.js', base + '/another/PING.mjs'],
    ['personas', { url: base + '/one.md', id: 'alice' }, base + '/alice.md'],
  ]) {
    const path = 'data/registry/' + name + '.jsonl'
    const changes = new Map([[path, [JSON.stringify(added)]]])
    assert.deepEqual(await checkSubmission(changes), [])
    const failures = await checkSubmission(changes, new Map([[path, JSON.stringify(previous)]]))
    assert.match(failures.join(), /重复/)
    assert.match(failures.join(), /已有来源/)
  }
})

const items = ['a', 'b', 'c'].map(tag => ({ tag, title: tag, files: [[tag + '.zip', Buffer.from('new')]] }))
function releases() {
  let number = 0
  const files = new Map()
  const drafts = new Map()
  const live = new Map()
  const events = []
  const asset = (name, bytes) => {
    const id = ++number
    files.set(id, bytes)
    return { name, id, size: bytes.length, state: 'uploaded', digest: 'sha256:' + digest(bytes) }
  }
  for (const { tag } of items)
    live.set(tag, { id: ++number, name: tag, body: 'old', assets: [asset(tag + '.zip', Buffer.from('old'))] })
  const flags = {}
  async function api(path, method = 'GET', data) {
    if (method === 'GET') return live.get(path.split('/').pop()) ?? null
    if (path === '/releases') {
      const draft = { ...data, id: ++number, assets: [] }
      drafts.set(draft.id, draft)
      return draft
    }
    const id = Number(path.split('/')[2])
    if (method === 'DOWNLOAD') {
      const bytes = files.get(Number(path.split('/').pop()))
      if (flags.readback && bytes.toString() === 'new' && live.get('b')?.assets[0].id === Number(path.split('/').pop()))
        return Buffer.from('bad')
      return bytes
    }
    const draft = drafts.get(id)
    if (method === 'DELETE') {
      if (draft) drafts.delete(id)
      for (const [key, value] of live) if (value.id === id) {
        live.delete(key)
        events.push('delete ' + key)
      }
      return
    }
    if (method === 'PATCH') {
      const published = { ...draft, ...data }
      live.set(data.tag_name, published)
      drafts.delete(id)
      return published
    }
    events.push('upload ' + draft.name)
    if (flags.upload === draft.name) throw Error('HTTP 503')
    const uploaded = asset(path.split('name=')[1], data)
    draft.assets.push(uploaded)
    return uploaded
  }
  return { api, flags, live, drafts, events }
}

test('第二个附件上传失败，所有旧 Release 保持原样', async () => {
  const mock = releases()
  mock.flags.upload = 'b'
  await assert.rejects(publishBatch(items, mock.api), /503/)
  assert.deepEqual(mock.events, ['upload a', 'upload b'])
  assert.equal(mock.drafts.size, 0)
  assert.equal(mock.live.size, 3)
})

test('整批先上传，发布后回读失败会恢复旧包并回写已成功的记录，重跑可续传', async () => {
  const mock = releases()
  mock.flags.readback = true
  const checkpoints = []
  const checkpoint = (done, complete) => checkpoints.push([done.map(item => item.tag), complete])
  await assert.rejects(publishBatch(items, mock.api, { checkpoint }), /校验失败/)
  assert.deepEqual(mock.events.slice(0, 3), ['upload a', 'upload b', 'upload c'])
  assert.equal(mock.live.get('b').body, 'old')
  assert.deepEqual(checkpoints, [[['a'], false]])
  assert.equal(mock.drafts.size, 0)
  mock.flags.readback = false
  mock.events.length = 0
  await publishBatch(items, mock.api, { checkpoint, resume: true })
  assert.ok(!mock.events.includes('delete a'))
  assert.deepEqual(checkpoints.at(-1), [['a', 'b', 'c'], true])
})

test('上游不可用且无可用镜像时 CLI 只写报告，保留旧索引和首页', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'market-cli-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  const prior = JSON.stringify({ entries: [{ id: 'user/ping', source, artifact: pkg.aurabot.artifact }] })
  const mock = join(cwd, 'offline.mjs')
  await writeFile(mock, 'globalThis.fetch = async () => new Response("offline", { status: 503 })')
  await writeFile(join(cwd, 'registry'), JSON.stringify(source))
  await writeFile(join(cwd, 'empty'), '')
  await writeFile(join(cwd, 'market.json'), prior)
  await writeFile(join(cwd, 'index.html'), 'old page')
  const cli = fileURLToPath(new URL('../lib/index.js', import.meta.url))
  const run = spawnSync(process.execPath, ['--import', pathToFileURL(mock).href, cli, 'build', '--verify-upstream',
    '--registry', 'registry', '--personas', 'empty', '--scripts', 'empty', '--out', 'market.json',
    '--report', 'report.md'], { cwd, encoding: 'utf8', timeout: 15000 })
  assert.equal(run.status, 1, run.stderr)
  assert.match(run.stderr, /已阻止发布/)
  assert.equal(await readFile(join(cwd, 'market.json'), 'utf8'), prior)
  assert.equal(await readFile(join(cwd, 'index.html'), 'utf8'), 'old page')
  for (const file of ['report.md', 'report.html']) {
    const report = await readFile(join(cwd, file), 'utf8')
    assert.match(report, /20%/)
    assert.match(report, /503/)
  }
})
