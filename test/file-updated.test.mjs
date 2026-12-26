import test from 'node:test'
import assert from 'node:assert/strict'
import { stampMarketFiles } from '../lib/build.js'

test('脚本与人格独立记录内容最后变更时间，重建不覆盖旧时间', () => {
  const first = '2026-12-20T09:00:00.000Z'
  const next = '2026-12-21T09:00:00.000Z'
  const row = { id: 'same', sha256: 'a', source: 'path', updatedAt: first }
  const previous = { scripts: [row], personas: [{ ...row, sha256: 'b' }] }
  const build = { generatedAt: next, scripts: [{ ...row }], personas: [{ ...row }] }
  stampMarketFiles(build, previous)
  assert.equal(build.scripts[0].updatedAt, first)
  assert.equal(build.personas[0].updatedAt, next)
  build.scripts[0].source = 'new'
  stampMarketFiles(build, previous)
  assert.equal(build.scripts[0].updatedAt, next)
})
