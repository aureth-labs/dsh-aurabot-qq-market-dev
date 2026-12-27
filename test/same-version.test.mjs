import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { packages, replaceRelease } from '../.github/scripts/publish.mjs'
import { checkSubmission } from '../.github/scripts/registry-integrity.mjs'

const bytes = readFileSync(new URL('fixtures/ping-beta1.zip', import.meta.url))
const sha256 = createHash('sha256').update(bytes).digest('hex')
const repo = 'tester/plugins'
const version = '2.0.0-beta.1'
const tag = 'ping-v' + version
const url = 'https://github.com/' + repo + '/releases/download/' + tag + '/' + tag + '.zip'
const artifact = { url, size: bytes.length, sha256 }
const state = { ping: { version, artifact } }

test('同版本也替换，先校验上传结果，保留历史标签', async () => {
  const [item] = packages(state, repo, () => bytes)
  assert.throws(() => packages(state, repo, () => Buffer.from('bad')), /ZIP/)
  for (const broken of [false, true]) {
    const calls = []
    async function api(path, method = 'GET', data) {
      calls.push(method + ' ' + path)
      if (method === 'GET') return { id: 11, assets: [] }
      if (method === 'DOWNLOAD') return bytes
      if (path === '/releases') {
        assert.equal(data.draft, true)
        return { id: 12 }
      }
      if (path.includes('/assets')) {
        assert.deepEqual(data, bytes)
        return { name: tag + '.zip', size: bytes.length, state: 'uploaded',
          digest: broken ? 'invalid' : 'sha256:' + sha256 }
      }
      if (method === 'PATCH') return { ...data, html_url: url, assets: [{ id: 9, name: tag + '.zip', size: bytes.length }] }
    }
    if (broken) await assert.rejects(replaceRelease(item, api), /附件校验/)
    else await replaceRelease(item, api)
    assert.deepEqual(calls, ['GET /releases/tags/' + tag, 'POST /releases',
      'POST /releases/12/assets?name=' + tag + '.zip',
      ...(broken ? ['DELETE /releases/12'] : ['GET /releases/tags/' + tag, 'DELETE /releases/11', 'PATCH /releases/12', 'DOWNLOAD /releases/assets/9'])])
  }
})

test('投稿审核覆盖版本记录、ZIP 下载状态、大小、摘要和包内清单', async t => {
  const manifest = JSON.parse(readFileSync(new URL('fixtures/good.json', import.meta.url)))
  manifest.name = 'ping'
  manifest.version = version
  delete manifest.aurabot.artifact
  const source = 'https://github.com/' + repo + '/blob/' + 'a'.repeat(40) + '/modules/ping/package.json'
  const input = new Map([['data/registry/registry.jsonl', [JSON.stringify(source)]]])
  let ledger = state
  let status = 200
  t.mock.method(globalThis, 'fetch', async path => {
    if (path.endsWith('/package.json')) return Response.json(manifest)
    if (path.endsWith('/versions.json')) return Response.json(ledger)
    assert.equal(path, url)
    return new Response(bytes, { status })
  })
  assert.deepEqual(await checkSubmission(input), [])
  ledger = {}
  assert.match(String(await checkSubmission(input)), /缺少/)
  ledger = state
  status = 404
  assert.match(String(await checkSubmission(input)), /404/)
  status = 200
  for (const change of [{ size: bytes.length + 1 }, { sha256: '0'.repeat(64) }]) {
    ledger = { ping: { version, artifact: { ...artifact, ...change } } }
    assert.match(String(await checkSubmission(input)), /大小或 SHA-256/)
  }
  ledger = state
  manifest.aurabot.api++
  assert.match(String(await checkSubmission(input)), /不符|api/)
})
