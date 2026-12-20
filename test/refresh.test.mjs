import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { mirrorArtifacts } from '../lib/artifacts.js'
import { buildMarket } from '../lib/build.js'
import { buildPersonas } from '../lib/personas.js'
import { buildScripts } from '../lib/scripts.js'

async function workspace(t) {
  const dir = await mkdtemp(join(tmpdir(), 'market-refresh-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

test('同版本复用已校验的 ZIP，升级、来源变更或镜像损坏时重新下载', async (t) => {
  const root = await workspace(t)
  const pkg = JSON.parse(await readFile(new URL('./fixtures/good.json', import.meta.url)))
  const archive = await readFile(new URL('./fixtures/ping-beta1.zip', import.meta.url))
  const sha256 = createHash('sha256').update(archive).digest('hex')
  pkg.name = 'ping'
  pkg.version = '2.0.0-beta.1'
  const url = 'https://example.com/ping.zip'
  pkg.aurabot.artifact = { url, sha256, size: archive.length }
  const source = join(root, 'package.json')
  await writeFile(source, JSON.stringify(pkg))
  const sources = [{ owner: 'tester', url: source }]
  let downloads = 0
  t.mock.method(globalThis, 'fetch', async (target) => {
    assert.equal(target, url)
    downloads++
    return new Response(archive)
  })

  const first = await buildMarket(sources)
  await mirrorArtifacts(first, root)
  assert.deepEqual(first.failures, [])
  assert.equal(downloads, 1)
  const old = first.index.entries[0]
  const path = join(root, old.artifact.mirror)
  const repeat = async (overrides, expected) => {
    const entries = [{ ...old, ...overrides }]
    const result = await buildMarket(sources, { previous: entries })
    const output = await workspace(t)
    const before = downloads
    const reused = await mirrorArtifacts(result, output, undefined, { entries, root })
    assert.deepEqual(result.failures, [])
    assert.equal(reused, expected)
    assert.equal(downloads - before, 1 - expected)
    assert.deepEqual(await readFile(join(output, old.artifact.mirror)), archive)
  }
  await repeat({}, 1)
  await repeat({ version: '1.0.0' }, 0)
  await repeat({ source: 'other' }, 0)
  await repeat({ artifact: { ...old.artifact, sha256: 'a'.repeat(64) } }, 0)
  await writeFile(path, Buffer.alloc(archive.length))
  await repeat({}, 0)
  await rm(path)
  await repeat({}, 0)

  // 即使缓存的哈希和大小正确，压缩包里的版本也必须与清单一致。
  pkg.version = '3.0.0'
  await writeFile(source, JSON.stringify(pkg))
  await writeFile(path, archive)
  const invalid = await buildMarket(sources)
  await mirrorArtifacts(invalid, root, undefined, {
    root,
    entries: [{ ...old, version: pkg.version }],
  })
  assert.equal(invalid.index.entries.length, 0)
  assert.match(invalid.failures[0].reason, /与索引/)
})

test('每轮重新读取无版本人格和未递增版本的脚本，内容变化时更新哈希和脚本镜像', async (t) => {
  const root = await workspace(t)
  const base = 'https://github.com/tester/demo/blob/' + 'a'.repeat(40)
  const scripts = join(root, 'scripts.jsonl')
  const personas = join(root, 'personas.jsonl')
  await writeFile(scripts, base + '/ping.js')
  await writeFile(personas, base + '/alice.md')
  let revision = 0
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push(url)
    assert.equal(options.headers['cache-control'], 'no-cache')
    return new Response(
      url.endsWith('.js')
        ? "export const version = '1.0.0'\nexport function apply() { return " + revision + ' }'
        : '---\nname: Alice\n---\n正文 ' + revision,
    )
  })
  const run = async () => {
    revision++
    const [script] = await buildScripts(scripts, root)
    const [persona] = await buildPersonas(personas)
    return { script, persona }
  }
  const first = await run()
  const second = await run()
  assert.equal(requests.length, 4)
  assert.deepEqual(requests.slice(0, 2), requests.slice(2))
  assert.equal(first.script.version, second.script.version)
  assert.notEqual(first.script.sha256, second.script.sha256)
  assert.notEqual(first.persona.sha256, second.persona.sha256)
  assert.notEqual(first.script.mirror, second.script.mirror)
  assert.match(await readFile(join(root, second.script.mirror), 'utf8'), /return 2/)
})
