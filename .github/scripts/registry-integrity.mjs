import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseRegistry } from '../../lib/registry.js'
import { fileIdentity } from '../../lib/identity.js'
import { buildMarket, registeredPlugins } from '../../lib/build.js'
import { mirrorArtifacts } from '../../lib/artifacts.js'
import { buildScripts } from '../../lib/scripts.js'
import { buildPersonas } from '../../lib/personas.js'

// Only use the trusted main branch's parsers. Never check out or run submission code.
export async function checkSubmission(changes, registries = new Map()) {
  const dir = await mkdtemp(join(tmpdir(), 'market-review-'))
  const failures = []
  try {
    for (const [path, lines] of changes) {
      const current = registries.get(path) ?? ''
      if (path === 'data/registry/registry.jsonl') {
        const result = await buildMarket(lines.map(line => ({ url: JSON.parse(line) })))
        const { sources, errors } = parseRegistry(current)
        if (errors.length) throw Error('主分支收录表格式异常，暂停自动合并')
        const owners = new Set(result.index.entries.map(entry => entry.owner))
        const existing = await registeredPlugins(sources, owners)
        result.index.entries = result.index.entries.filter(({ artifact, source, id, packageName }) => {
          const conflict = existing.find(row => row.id === id ||
            (packageName?.startsWith('@') && row.packageName === packageName))
          if (conflict) {
            failures.push({ source, reason: '插件 ID 或包名重复 ' + id + '，请更换包名。已有来源 ' + conflict.source })
            return false
          }
          const repository = source.split('/blob/')[0]
          if (artifact.url.startsWith(repository + '/releases/download/') &&
              new URL(artifact.url).pathname.startsWith(new URL(repository).pathname + '/releases/download/')) return true
          failures.push({ source, reason: '自动审核仅接受投稿仓库自己的 GitHub Release ZIP，其他来源需人工审核' })
          return false
        })
        await mirrorArtifacts(result, dir)
        failures.push(...result.failures)
        if (result.renamed.length) failures.push({ source: path, reason: '重复的插件 ID' })
      } else {
        const kind = path === 'data/registry/scripts.jsonl' ? '脚本' : '人格'
        const existing = new Map()
        for (const line of current.split(/\r?\n/)) {
          const value = line.trim()
          if (!value || value.startsWith('#')) continue
          const { id, source } = fileIdentity(value, kind)
          existing.set(id, source)
        }
        const file = join(dir, 'submission.jsonl')
        await writeFile(file, lines.join('\n') + '\n')
        if (!['data/registry/scripts.jsonl', 'data/registry/personas.jsonl'].includes(path)) throw Error('不支持的收录表')
        const items = kind === '脚本' ? await buildScripts(file, dir, failures) : await buildPersonas(file, failures)
        for (const item of items) {
          if (existing.has(item.id)) failures.push({ source: item.source,
            reason: kind + ' ID 重复 ' + item.id + '，请更换文件名。已有来源 ' + existing.get(item.id) })
        }
      }
    }
    return failures.map(({ source, reason }) => source + ' — ' + reason)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
