import { readFile } from 'node:fs/promises'
import { DEFAULT_PANEL, ownerFromSource, qualify, validateManifest } from './validate.js'
import type { MarketEntry, MarketIndex, PackageManifest, Source } from './types.js'

export interface Failure {
  source: string
  id?: string
  reason: string
}

export interface BuildOptions {
  /** 已审核的 id，命中的条目标 verified: true */
  verified?: Set<string>
  /** 单条请求超时，默认 15 秒 */
  timeoutMs?: number
}

export interface BuildResult {
  index: MarketIndex
  /** 清单本身不合法，整条跳过 */
  failures: Failure[]
  /** id 冲突后被改名的条目 */
  renamed: { from: string; to: string }[]
}

/** 市场保留可点击的清单链接，构建读取原始 JSON。 */
export function asRawView(url: string): string {
  return url.replace(/^https:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\//i, 'https://raw.githubusercontent.com/$1/$2/')
}

async function readJson(source: string, timeoutMs: number): Promise<unknown> {
  if (/^https?:\/\//i.test(source)) {
    const res = await fetch(asRawView(source), {
      headers: {
        'user-agent': 'aurabot-market/0.1 (+https://github.com/aureth-labs/dsh-aurabot-qq-market-dev)',
        accept: 'application/json',
      },
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`)
    return await res.json()
  }
  return JSON.parse(await readFile(source, 'utf8')) as unknown
}

function authorOf(manifest: PackageManifest): string {
  if (typeof manifest.author === 'string') return manifest.author
  return manifest.author?.name ?? ''
}

interface Candidate {
  id: string
  owner: string
  name: string
  manifest: PackageManifest
  source: string
}

function toEntry(candidate: Candidate, id: string, verified: boolean): MarketEntry {
  const { manifest, owner, name, source } = candidate
  return {
    id,
    owner,
    name,
    packageName: manifest.name,
    version: manifest.version,
    displayName: manifest.aurabot.displayName || name,
    description: manifest.description ?? '',
    panel: manifest.aurabot.panel ?? DEFAULT_PANEL,
    category: manifest.aurabot.category,
    capabilities: manifest.aurabot.capabilities,
    kind: manifest.aurabot.kind ?? 'plugin',
    platforms: manifest.aurabot.platforms ?? ['*'],
    requires: manifest.aurabot.requires ?? [],
    minPluginVersion: manifest.aurabot.minPluginVersion,
    api: manifest.aurabot.api,
    license: manifest.license ?? '',
    author: authorOf(manifest),
    artifact: manifest.aurabot.artifact,
    source,
    verified,
  }
}

/**
 * 拉取 registry 里的每个 package.json，校验后合成市场索引。
 * 清单不合法只记进 failures 并跳过这一条，不影响其它条目，也不让整次构建失败。
 *
 * 作者只写包名；owner 来自收录地址（GitHub 仓库地址），拼成全局唯一的 `owner/name`。
 */
export async function buildMarket(sources: Source[], options: BuildOptions = {}): Promise<BuildResult> {
  const verified = options.verified ?? new Set<string>()
  const timeoutMs = options.timeoutMs ?? 15_000
  const failures: Failure[] = []
  const candidates: Candidate[] = []

  for (const item of sources) {
    const source = item.url
    const owner = ownerFromSource(item.url, item.owner)
    if (!owner) {
      failures.push({ source, reason: '看不出 owner：收录地址要是 GitHub 仓库里的文件链接' })
      continue
    }
    try {
      const raw = await readJson(item.url, timeoutMs)
      const { errors, manifest } = validateManifest(raw)
      if (!manifest) {
        failures.push({ source, reason: errors.join('；') })
        continue
      }
      const official = ['shangxueink','aureth-labs'].includes(owner) && manifest.name.startsWith('@aurabot-plugin/')
      if (!official && manifest.name.startsWith('@') && !manifest.name.startsWith('@' + owner + '/')) {
        failures.push({ source, reason: '包 scope 与收录来源 owner 不一致' })
        continue
      }
      const name = manifest.name.split('/').at(-1)!
      candidates.push({ id: qualify(owner, name), owner, name, manifest, source })
    } catch (error) {
      failures.push({ source, reason: (error as Error).message })
    }
  }

  // 同 id 冲突：按 owner 首字母排，先到的保住 id，后来的加 -2 / -3 后缀
  const grouped = new Map<string, Candidate[]>()
  for (const candidate of candidates) {
    const list = grouped.get(candidate.id)
    if (list) list.push(candidate)
    else grouped.set(candidate.id, [candidate])
  }

  // Scoped npm identities cannot be disambiguated by adding a suffix to the source ID.
  const packages = new Set<string>()
  for(const candidate of candidates){
    const pkg=candidate.manifest.name
    if(!pkg.startsWith('@'))continue
    if(packages.has(pkg))failures.push({source:candidate.source,reason:'重复的 npm 包名：'+pkg})
    packages.add(pkg)
  }
  const entries: MarketEntry[] = []
  const renamed: { from: string; to: string }[] = []
  for (const [id, group] of grouped) {
    group.sort((a, b) => a.owner.localeCompare(b.owner) || a.source.localeCompare(b.source))
    group.forEach((candidate, index) => {
      const finalId = index === 0 ? id : `${candidate.id}-${index + 1}`
      if (finalId !== id) renamed.push({ from: id, to: finalId })
      entries.push(toEntry(candidate, finalId, verified.has(finalId) || verified.has(id)))
    })
  }

  entries.sort((a, b) => a.id.localeCompare(b.id))
  return {
    index: { schema: 2, generatedAt: new Date().toISOString(), entries },
    failures,
    renamed,
  }
}
