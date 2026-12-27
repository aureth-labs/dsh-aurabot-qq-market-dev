import { createHash } from 'node:crypto'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { verifyManifest } from './artifacts.js'
import type { BuildResult } from './build.js'
import type { MarketIndex, MarketEntry, MarketScript, MarketPersona } from './types.js'

type Snapshot = Pick<MarketIndex, 'entries' | 'scripts' | 'personas'>
type Row = MarketEntry | MarketScript | MarketPersona
const labels = { entries: '插件', scripts: '脚本', personas: '人格' } as const

async function restore(row: Row, root: string, output: string) {
  const file = 'artifact' in row ? row.artifact : row
  const { sha256, size } = file
  if (!/^[a-f0-9]{64}$/.test(sha256) || !Number.isSafeInteger(size) || size <= 0 || size > 25 * 1024 * 1024)
    throw Error('旧索引的摘要或大小无效')
  if (!('mirror' in file) || !file.mirror) {
    // Persona bodies stay in the author's repository. Only the pinned metadata can be restored.
    if (!('rawUrl' in row) || !/\/([a-f0-9]{40})\/.+\.md$/i.test(row.rawUrl))
      throw Error('没有可验证的旧镜像')
    return
  }
  const path = file.mirror
  const extensions = 'artifact' in row ? ['zip'] : ['js', 'mjs']
  if (!extensions.some(ext => path === 'artifacts/' + sha256 + '.' + ext)) throw Error('旧镜像路径不匹配')
  const previous = join(root, path)
  if ((await stat(previous)).size !== size) throw Error('旧镜像大小不匹配')
  const bytes = await readFile(previous)
  if (createHash('sha256').update(bytes).digest('hex') !== sha256) throw Error('旧镜像摘要不匹配')
  if ('artifact' in row) await verifyManifest(bytes, row)
  if (resolve(root) !== resolve(output)) await writeFile(join(output, path), bytes)
}

export async function protectBuild(
  result: BuildResult, prior: Snapshot, root: string, output: string,
  registered: Record<keyof Snapshot, Set<string>>, verified: Set<string>,
) {
  const blocked: string[] = []
  const removed: string[] = []
  for (const kind of ['entries', 'scripts', 'personas'] as const) {
    const label = labels[kind]
    const rows = result.index[kind] ?? []
    const active = registered[kind]
    const previous = prior[kind] ?? []
    let expected = 0
    let lost = 0
    for (const old of previous) {
      if (!active.has(old.source)) {
        removed.push(label + ' · ' + old.id)
        continue
      }
      expected++
      if (rows.some(item => item.source === old.source)) continue
      const failure = result.failures.find(f => f.transient && f.source === old.source && (f.kind ?? '插件') === label)
      if (failure && !rows.some(item => item.id === old.id)) {
        try {
          await restore(old, root, output)
          if ('artifact' in old) result.index.entries.push({ ...old, verified: verified.has(old.id) })
          else if (kind === 'scripts') result.index.scripts!.push(old as MarketScript)
          else result.index.personas!.push(old as MarketPersona)
          failure.id = old.id
          failure.recovered = true
          continue
        } catch (error) {
          failure.reason += '。无法恢复上次记录，' + (error as Error).message
        }
      }
      lost++
    }
    // Count missing sources, not the net change. New submissions cannot mask an outage.
    if (expected && lost * 5 >= expected)
      blocked.push(label + '仍登记的 ' + expected + ' 项中有 ' + lost + ' 项丢失，达到 20% 保护线')
    else if (!rows.length && (active.size || previous.length))
      blocked.push(label + '收录数降至 0，请检查收录表和上游服务')
  }
  if (!result.index.entries.length && !result.index.scripts?.length && !result.index.personas?.length)
    blocked.push('市场没有可发布的条目')
  result.index.entries.sort((a, b) => a.id.localeCompare(b.id))
  result.blocked = blocked
  result.removed = removed
}
