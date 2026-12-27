import { checkResponse, retryRead, transientFlag } from './network.js'
import { pinnedFile } from './github-file.js'
import { dirname, join } from 'node:path'
import { readFile } from 'node:fs/promises'
import {
  DEFAULT_PANEL,
  ownerFromSource,
  qualify,
  validateArtifact,
  validateManifest,
} from './validate.js'
import { categoryOf } from './types.js'
import type { Artifact, MarketEntry, MarketIndex, PackageManifest, Source } from './types.js'

export interface Failure {
  source: string
  id?: string
  reason: string
  transient?: boolean
  recovered?: boolean
  kind?: string
}

const timestampPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i

export type PreviousEntry = Pick<MarketEntry, 'id' | 'version' | 'packageName'> &
  Partial<Pick<MarketEntry, 'updatedAt' | 'source' | 'artifact' | 'api'>>

export async function readPreviousIndex(path: string): Promise<Pick<MarketIndex, 'scripts' | 'personas'> & { entries: MarketEntry[] }> {
  try {
    const index = JSON.parse(await readFile(path, 'utf8'))
    if (!Array.isArray(index.entries)) throw Error('上次构建的市场索引缺少 entries')
    return index
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { entries: [] }
    throw error
  }
}

export async function readPreviousEntries(path: string): Promise<PreviousEntry[]> {
  return (await readPreviousIndex(path)).entries
}

export function stampMarketFiles(index: MarketIndex, previous: Pick<MarketIndex, 'scripts' | 'personas'>) {
  for (const kind of ['scripts', 'personas'] as const) {
    const last = new Map<string, { source: string; sha256: string; updatedAt?: string }>()
    for (const row of previous[kind] ?? []) last.set(row.id, row)
    for (const row of index[kind] ?? []) {
      const old = last.get(row.id)
      const stamp = old?.source === row.source && old.sha256 === row.sha256 ? old.updatedAt : undefined
      row.updatedAt = stamp && timestampPattern.test(stamp) && Number.isFinite(Date.parse(stamp))
        ? stamp : index.generatedAt
    }
  }
}

export interface BuildOptions {
  previous?: PreviousEntry[]
  verified?: Set<string>

  timeoutMs?: number
}

export interface BuildResult {
  index: MarketIndex

  failures: Failure[]
  blocked?: string[]
  removed?: string[]

  renamed: { from: string; to: string }[]
}

export function asRawView(url: string): string {
  return url.replace(
    /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/(?:blob|raw)\//i,
    'https://raw.githubusercontent.com/$1/$2/',
  )
}

async function readJson(source: string, timeoutMs: number): Promise<unknown> {
  if (/^https?:\/\//i.test(source)) {
    return retryRead(async () => {
      const res = await fetch(asRawView(source), {
        headers: {
          'user-agent':
            'aurabot-market/0.1 (+https://github.com/aureth-labs/dsh-aurabot-qq-market-dev)',
          accept: 'application/json',
        },
        signal: AbortSignal.timeout(timeoutMs),
      })
      checkResponse(res, '无法读取清单')
      return res.json()
    })
  }
  return JSON.parse(await readFile(source, 'utf8')) as unknown
}

async function githubSnapshot(
  source: string,
  refs: Map<string, Promise<string>>,
  timeoutMs: number,
) {
  const raw = asRawView(source)
  const match =
    /^https:\/\/raw\.githubusercontent\.com\/([\w.-]+)\/([\w.-]+)\/(.+?)\/((?:data\/)?modules\/[^/]+\/package\.json)$/i.exec(
      raw,
    ) ?? /^https:\/\/raw\.githubusercontent\.com\/([\w.-]+)\/([\w.-]+)\/([^/]+)\/(.+)$/i.exec(raw)
  if (!match) return raw
  const [, owner, repo, ref, path] = match
  if (!ref || /^[a-f0-9]{40}$/i.test(ref)) return raw
  const endpoint =
    'https://api.github.com/repos/' +
    owner +
    '/' +
    repo +
    '/commits/' +
    encodeURIComponent(decodeURIComponent(ref))
  if (!refs.has(endpoint)) {
    const headers: Record<string, string> = {
      accept: 'application/vnd.github.sha',
      'user-agent': 'aurabot-market',
    }
    if (process.env.GITHUB_TOKEN) headers.authorization = 'Bearer ' + process.env.GITHUB_TOKEN
    const request = retryRead(async () => {
      const response = await fetch(endpoint, { headers, signal: AbortSignal.timeout(timeoutMs) })
      if (response.status === 403 || response.status === 429) {
        const pinned = await pinnedFile(
          'https://raw.githubusercontent.com/' + owner + '/' + repo + '/' + encodeURIComponent(decodeURIComponent(ref)) + '/' + path,
          new Map(),
        )
        return new URL(pinned).pathname.split('/')[3]!
      }
      checkResponse(response, '无法读取 GitHub 提交')
      const sha = (await response.text()).trim()
      if (!/^[a-f0-9]{40}$/i.test(sha)) throw Error('GitHub 返回了无效的提交编号')
      return sha
    })
    refs.set(endpoint, request)
  }
  return (
    'https://raw.githubusercontent.com/' +
    owner +
    '/' +
    repo +
    '/' +
    (await refs.get(endpoint)) +
    '/' +
    path
  )
}

// Read just the declared identity. A missing ZIP or release ledger must not free an existing name.
export async function registeredPlugins(sources: Source[], owners: Set<string>) {
  const refs = new Map<string, Promise<string>>()
  const result = []
  const official = ['shangxueink', 'aureth-labs']
  for (const item of sources) {
    const owner = ownerFromSource(item.url, item.owner)
    if (!owner || (!owners.has(owner) && !(official.includes(owner) && official.some(o => owners.has(o))))) continue
    const snapshot = await githubSnapshot(item.url, refs, 15_000)
    const manifest = await readJson(snapshot, 15_000) as { name?: unknown }
    if (typeof manifest?.name !== 'string') throw Error('无法确认已收录的包名 ' + item.url)
    result.push({ id: qualify(owner, manifest.name.split('/').at(-1)!), packageName: manifest.name, source: item.url })
  }
  return result
}

export function versionsLocation(source: string): string {
  const raw = asRawView(source)
  const github = /^(https?:\/\/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/[^/]+)\//i.exec(raw)
  const cdn = /^(https?:\/\/(?:cdn\.)?jsdelivr\.net\/gh\/[^/]+\/[^/]+)\//i.exec(raw)
  const repoRoot = github?.[1] ?? cdn?.[1]
  if (repoRoot) return repoRoot + '/.aurabot/versions.json'
  const root = raw.replace(/[/\\](?:data[/\\])?(?:modules|manifests)[/\\][^/\\]+[/\\]package\.json$/, '')
  if (/^https?:\/\//i.test(raw))
    return new URL('.aurabot/versions.json', root === raw ? raw : root + '/').href
  return join(root === raw ? dirname(raw) : root, '.aurabot', 'versions.json')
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
  artifact: Artifact
  source: string
}

function toEntry(candidate: Candidate, id: string, verified: boolean, updatedAt: string): MarketEntry {
  const { manifest, owner, name, source } = candidate
  return {
    id,
    owner,
    name,
    packageName: manifest.name,
    version: manifest.version,
    updatedAt,
    displayName: manifest.aurabot.displayName || name,
    description: manifest.description ?? '',
    panel: manifest.aurabot.panel ?? DEFAULT_PANEL,
    category: categoryOf(manifest.aurabot.category, manifest.aurabot.kind),
    capabilities: manifest.aurabot.capabilities,
    kind: manifest.aurabot.kind ?? 'plugin',
    platforms: manifest.aurabot.platforms ?? ['*'],
    provides: manifest.aurabot.provides ?? [],
    requires: manifest.aurabot.requires ?? [],
    ...(manifest.aurabot.requiredPlugins?.length && { requiredPlugins: manifest.aurabot.requiredPlugins }),
    minPluginVersion: manifest.aurabot.minPluginVersion,
    api: manifest.aurabot.api,
    license: manifest.license ?? '',
    author: authorOf(manifest),
    artifact: candidate.artifact,
    source,
    verified,
  }
}

export async function buildMarket(
  sources: Source[],
  options: BuildOptions = {},
): Promise<BuildResult> {
  const generatedAt = new Date().toISOString()
  const previous = new Map(options.previous?.map((entry) => [entry.id, entry]))
  const verified = options.verified ?? new Set<string>()
  const timeoutMs = options.timeoutMs ?? 15_000
  const failures: Failure[] = []
  const candidates: Candidate[] = []
  const refs = new Map<string, Promise<string>>()
  const ledgers = new Map<string, Promise<unknown>>()

  for (const item of sources) {
    const source = item.url
    const owner = ownerFromSource(item.url, item.owner)
    if (!owner) {
      failures.push({ source, reason: '看不出 owner：收录地址要是 GitHub 仓库里的文件链接' })
      continue
    }
    try {
      const snapshot = await githubSnapshot(source, refs, timeoutMs)
      const raw = await readJson(snapshot, timeoutMs)
      const { errors, manifest } = validateManifest(raw)
      if (!manifest) {
        failures.push({ source, reason: errors.join('；') })
        continue
      }
      const official =
        ['shangxueink', 'aureth-labs'].includes(owner) &&
        manifest.name.startsWith('@aurabot-plugin/')
      if (
        !official &&
        manifest.name.startsWith('@') &&
        !manifest.name.startsWith('@' + owner + '/')
      ) {
        failures.push({ source, reason: '包 scope 与收录来源 owner 不一致' })
        continue
      }
      const name = manifest.name.split('/').at(-1)!

      let artifact = (raw as { aurabot: { artifact?: unknown } }).aurabot.artifact
      if (artifact === undefined) {
        const location = versionsLocation(snapshot)
        if (!ledgers.has(location)) ledgers.set(location, readJson(location, timeoutMs))
        const ledger = (await ledgers.get(location)) as Record<
          string,
          { version?: string; artifact?: unknown }
        > | null
        const record =
          ledger && Object.hasOwn(ledger, manifest.name) ? ledger[manifest.name] : undefined
        if (record?.version !== manifest.version)
          throw Error(
            'versions.json 缺少 ' + manifest.name + '@' + manifest.version + ' 的发布记录',
          )
        artifact = record.artifact
      }
      candidates.push({
        id: qualify(owner, name),
        owner,
        name,
        manifest,
        source,
        artifact: validateArtifact(artifact),
      })
    } catch (error) {
      failures.push({ source, reason: (error as Error).message, ...transientFlag(error) })
    }
  }

  const grouped = new Map<string, Candidate[]>()
  const scopedPackages = new Set<string>()
  for (const candidate of candidates) {
    const packageName = candidate.manifest.name
    if (packageName.startsWith('@')) {
      if (scopedPackages.has(packageName)) {
        failures.push({
          source: candidate.source,
          id: candidate.id,
          reason: '重复的 npm 包名：' + packageName,
        })
        continue
      }
      scopedPackages.add(packageName)
    }
    const list = grouped.get(candidate.id)
    if (list) list.push(candidate)
    else grouped.set(candidate.id, [candidate])
  }

  const entries: MarketEntry[] = []
  const renamed: { from: string; to: string }[] = []
  for (const [id, group] of grouped) {
    group.sort((a, b) => a.owner.localeCompare(b.owner) || a.source.localeCompare(b.source))
    group.forEach((candidate, index) => {
      const finalId = index === 0 ? id : `${candidate.id}-${index + 1}`
      if (finalId !== id) renamed.push({ from: id, to: finalId })
      const old = previous.get(finalId)
      const sameVersion =
        old?.version === candidate.manifest.version &&
        (!old.packageName || old.packageName === candidate.manifest.name)
      const stamp = sameVersion && (!old.artifact || old.artifact.sha256 === candidate.artifact.sha256)
        ? old.updatedAt : undefined
      const updatedAt =
        stamp && timestampPattern.test(stamp) && Number.isFinite(Date.parse(stamp))
          ? stamp
          : generatedAt
      entries.push(toEntry(candidate, finalId, verified.has(finalId) || verified.has(id), updatedAt))
    })
  }

  entries.sort((a, b) => a.id.localeCompare(b.id))
  return {
    index: { schema: 2, generatedAt, entries },
    failures,
    renamed,
  }
}
