import { transientFlag } from './network.js'
import { createFileReader } from './github-file.js'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { fileIdentity } from './identity.js'
import type { Failure } from './build.js'
import type { MarketPersona } from './types.js'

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

export async function buildPersonas(
  registry: string,
  failures?: Failure[],
  readSource = createFileReader(),
) {
  const cards: MarketPersona[] = []
  const urls = new Set<string>()
  const lines = (await readFile(registry, 'utf8')).split(/\r?\n/)
  for (const [index, line] of lines.entries()) {
    const value = line.trim()
    if (!value || value.startsWith('#')) continue
    let source = registry + ':' + (index + 1)
    try {
      const identity = fileIdentity(value, '人格')
      source = identity.source
      const { id, raw, filename } = identity
      if (urls.has(source)) throw Error('重复的人格文件链接')
      if (cards.some(item => item.id === id)) throw Error('人格 ID 无效或重复，请更换文件名或指定独立的 id')
      const { rawUrl, bytes, size } = await readSource(raw, '人格')
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text)
      const body = text.slice(header?.[0].length ?? 0).replace(/\s+/gu, '')
      if (!body) throw Error('人格正文为空')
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
        characterCount: [...body].length,
        size,
        sha256: createHash('sha256').update(bytes).digest('hex'),
        source,
        rawUrl,
      })
      urls.add(source)
    } catch (error) {
      const reason = '人格索引第 ' + (index + 1) + ' 行：' + (error as Error).message
      if (!failures) throw Error(reason)
      failures.push({ source, reason, kind: '人格', ...transientFlag(error) })
    }
  }
  return cards
}
