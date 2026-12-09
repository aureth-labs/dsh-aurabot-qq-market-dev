import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { asRawView, type Failure } from './build.js'
import type { MarketPersona } from './types.js'

const validId = (id: string) =>
  /^[a-z0-9_-]{1,40}$/.test(id) && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(id)

function stripQuotes(value: string): string {
  const trimmed = value.trim()
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim()
  }
  return trimmed
}

function parseReferenceImages(raw: string, listItems: string[]): string[] {
  let items: string[] = []
  const trimmed = raw.trim()
  if (trimmed) {
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
      try {
        const parsed = JSON.parse(trimmed)
        if (Array.isArray(parsed)) items = parsed.map((item) => stripQuotes(String(item ?? '')))
      } catch {
        items = trimmed
          .slice(1, -1)
          .split(/[,，]+/)
          .map((item) => stripQuotes(item))
      }
    } else {
      items = trimmed.split(/[,，]+/).map((item) => stripQuotes(item))
    }
  } else if (listItems.length) {
    items = listItems.map((item) => stripQuotes(item))
  }
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of items) {
    if (!item) continue
    try {
      const url = new URL(item)
      if (url.protocol !== 'https:' && url.protocol !== 'http:') continue
      if (seen.has(url.href)) continue
      seen.add(url.href)
      out.push(url.href)
      if (out.length >= 8) break
    } catch {
      continue
    }
  }
  return out
}

const git = promisify(execFile)
async function pinnedFile(raw: string, refs: Map<string, Promise<string>>) {
  const [, owner, repo, ref, ...path] = new URL(raw).pathname.split('/')
  if (/^[0-9a-f]{40}$/i.test(ref!)) return raw
  const name = decodeURIComponent(ref!)
  if (!/^[\p{L}\p{N}._/-]+$/u.test(name)) throw Error('无效的 Git 引用，请使用文件永久链接')
  const repository = 'https://github.com/' + owner + '/' + repo + '.git'
  const key = repository + '#' + name
  if (!refs.has(key)) {
    const branch = 'refs/heads/' + name,
      tag = 'refs/tags/' + name
    const resolve = git(
      'git',
      [
        '-c',
        'credential.helper=',
        'ls-remote',
        '--exit-code',
        '--',
        repository,
        branch,
        tag,
        tag + '^{}',
      ],
      {
        timeout: 15000,
        windowsHide: true,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      },
    ).then(({ stdout }) => {
      const hashes = new Map(
        stdout
          .trim()
          .split(/\r?\n/)
          .map((line) => {
            const [sha, reference] = line.split('\t')
            return [reference, sha] as const
          }),
      )
      const sha = hashes.get(branch) || hashes.get(tag + '^{}') || hashes.get(tag)
      if (!sha || !/^[a-f0-9]{40}$/.test(sha)) throw Error('无法解析 Git 提交')
      return sha
    })
    refs.set(key, resolve)
  }
  return (
    'https://raw.githubusercontent.com/' + [owner, repo, await refs.get(key), ...path].join('/')
  )
}

export async function buildPersonas(registry: string, failures?: Failure[]) {
  const cards: MarketPersona[] = []
  const refs = new Map<string, Promise<string>>()
  const urls = new Set<string>()
  const lines = (await readFile(registry, 'utf8')).split(/\r?\n/)
  for (const [index, line] of lines.entries()) {
    const value = line.trim()
    if (!value || value.startsWith('#')) continue
    let source = registry + ':' + (index + 1)
    try {
      const entry = /^["{]/.test(value) ? JSON.parse(value) : value
      const input = typeof entry === 'string' ? entry : entry?.url
      const url = new URL(input)
      if (
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        url.port ||
        !['github.com', 'raw.githubusercontent.com'].includes(url.hostname)
      )
        throw Error('需要公开的 GitHub Markdown 文件链接')
      url.search = url.hash = ''
      const raw = asRawView(url.href)
      if (!/^https:\/\/raw\.githubusercontent\.com\/[\w.-]+\/[\w.-]+\/[^/]+\/.+\.md$/i.test(raw))
        throw Error('链接必须指向 .md 文件')
      source = raw.replace(
        /^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\//,
        'https://github.com/$1/$2/blob/',
      )
      const filename = decodeURIComponent(url.pathname.split('/').at(-1)!).slice(0, -3)
      if (!filename.trim() || /[\x00-\x1f/\\]/.test(filename)) throw Error('文件名无效')
      const slug = filename.toLowerCase()
      const id =
        typeof entry === 'object' && entry.id !== undefined
          ? entry.id
          : validId(slug)
            ? slug
            : 'card-' + createHash('sha256').update(source).digest('hex').slice(0, 16)
      if (typeof id !== 'string' || !validId(id) || cards.some((card) => card.id === id))
        throw Error('人格 ID 无效或重复，可在索引行指定独立的 id')
      if (urls.has(source)) throw Error('重复的人格文件链接')
      const rawUrl = await pinnedFile(raw, refs)
      const response = await fetch(rawUrl, {
        signal: AbortSignal.timeout(15_000),
        redirect: 'error',
      })
      if (!response.ok || !response.body)
        throw Error('GitHub 文件读取失败，HTTP ' + response.status)
      const chunks: Uint8Array[] = []
      let size = 0
      for await (const chunk of response.body) {
        size += chunk.byteLength
        if (size > 256 * 1024) throw Error('人格文件超过 256 KiB')
        chunks.push(chunk)
      }
      const bytes = Buffer.concat(chunks)
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text)
      if (!text.slice(header?.[0].length ?? 0).trim()) throw Error('人格正文为空')
      const fields = new Map<string, string>()
      const refListItems: string[] = []
      let inRefList = false
      for (const line of (header?.[1] || '').split(/\r?\n/)) {
        if (inRefList) {
          const item = /^\s*-\s*(.+)$/.exec(line)
          if (item) {
            refListItems.push(item[1]!.trim())
            continue
          }
          inRefList = false
        }
        const match = /^(name|description|tags|referenceImages):[ \t]*(.*)$/.exec(line)
        if (match) {
          const key = match[1]!
          const val = match[2]!.trim()
          fields.set(key, val)
          if (key === 'referenceImages' && !val) inRefList = true
        }
      }
      const tags = (fields.get('tags') || '')
        .replace(/^\[|\]$/g, '')
        .split(/[,，]/)
        .map((t) => t.trim())
        .filter(Boolean)
      const referenceImages = parseReferenceImages(
        fields.get('referenceImages') || '',
        refListItems,
      )
      cards.push({
        id,
        name: fields.get('name') || filename,
        description: (fields.get('description') || '').slice(0, 240),
        tags: [...new Set(tags)].slice(0, 12),
        ...(referenceImages.length ? { referenceImages } : {}),
        size,
        sha256: createHash('sha256').update(bytes).digest('hex'),
        source,
        rawUrl,
      })
      urls.add(source)
    } catch (error) {
      const reason = '人格索引第 ' + (index + 1) + ' 行：' + (error as Error).message
      if (!failures) throw Error(reason)
      failures.push({ source, reason })
    }
  }
  return cards
}
