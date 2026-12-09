import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { asRawView, type Failure } from './build.js'
import type { MarketScript } from './types.js'

const validId = (id: string) =>
  /^[a-z][a-z0-9-]{1,39}$/.test(id) && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(id)

const NAMED_APPLY_RE =
  /\bexport\s+(?:async\s+)?function\s+apply\b|\bexport\s+(?:const|let|var)\s+apply\b|\bexport\s*\{[^}]*\bapply\b[^}]*\}/

const git = promisify(execFile)

async function pinnedFile(raw: string, refs: Map<string, Promise<string>>) {
  const [, owner, repo, ref, ...path] = new URL(raw).pathname.split('/')
  if (/^[0-9a-f]{40}$/i.test(ref!)) return raw
  const name = decodeURIComponent(ref!)
  if (!/^[\p{L}\p{N}._/-]+$/u.test(name)) throw Error('无效的 Git 引用，请使用文件永久链接')
  const repository = 'https://github.com/' + owner + '/' + repo + '.git'
  const key = repository + '#' + name
  if (!refs.has(key)) {
    const branch = 'refs/heads/' + name
    const tag = 'refs/tags/' + name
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
      { timeout: 15000, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } },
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

function unquoteStringLiteral(raw: string): string {
  const trimmed = raw.trim()
  if (trimmed.length < 2) return trimmed
  const quote = trimmed[0]
  if ((quote === '"' || quote === "'") && trimmed.endsWith(quote)) {
    try {
      if (quote === '"') return JSON.parse(trimmed)
      return trimmed
        .slice(1, -1)
        .replace(/\\(['"\\])/g, '$1')
        .replace(/\\n/g, '\n')
    } catch {
      return trimmed.slice(1, -1)
    }
  }
  return trimmed
}

function extractExportString(text: string, field: string): string {
  const re = new RegExp(
    `^\\s*export\\s+const\\s+${field}\\s*=\\s*("(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*')`,
    'm',
  )
  const match = re.exec(text)
  return match?.[1] ? unquoteStringLiteral(match[1]).trim() : ''
}

function extractExportTags(text: string): string[] {
  const match = /^\s*export\s+const\s+tags\s*=\s*\[([^\]]*)\]/m.exec(text)
  if (!match?.[1]) return []
  const out: string[] = []
  for (const part of match[1].split(',')) {
    const cleaned = unquoteStringLiteral(part).trim()
    if (cleaned) out.push(cleaned)
  }
  return [...new Set(out)].slice(0, 12)
}

function extractJsdocField(text: string, field: string): string {
  const header = /^\s*\/\*\*([\s\S]*?)\*\//.exec(text)?.[1]
  if (!header) return ''
  const re = new RegExp(`@${field}\\s+([^\\r\\n*]+)`, 'i')
  return re.exec(header)?.[1]?.trim() || ''
}

export async function buildScripts(registry: string, output?: string, failures?: Failure[]) {
  const scripts: MarketScript[] = []
  const refs = new Map<string, Promise<string>>()
  const urls = new Set<string>()
  let content: string
  try {
    content = await readFile(registry, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return scripts
    throw error
  }
  const artifactsDir = output ? join(output, 'artifacts') : ''
  if (artifactsDir) await mkdir(artifactsDir, { recursive: true })
  const lines = content.split(/\r?\n/)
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
      ) {
        throw Error('需要公开的 GitHub JavaScript 文件链接')
      }
      url.search = url.hash = ''
      const raw = asRawView(url.href)
      if (
        !/^https:\/\/raw\.githubusercontent\.com\/[\w.-]+\/[\w.-]+\/[^/]+\/.+\.m?js$/i.test(raw)
      ) {
        throw Error('链接必须指向 .js 或 .mjs 文件')
      }
      source = raw.replace(
        /^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\//,
        'https://github.com/$1/$2/blob/',
      )
      const [, owner] = new URL(raw).pathname.split('/')
      const rawName = decodeURIComponent(url.pathname.split('/').at(-1)!)
      const ext = rawName.toLowerCase().endsWith('.mjs') ? '.mjs' : '.js'
      const base = rawName.slice(0, -ext.length)
      if (!base.trim() || /[\x00-\x1f/\\]/.test(base)) throw Error('文件名无效')
      const slug = base.toLowerCase()
      const id = typeof entry === 'object' && entry.id !== undefined ? entry.id : slug
      if (typeof id !== 'string' || !validId(id) || scripts.some((item) => item.id === id)) {
        throw Error('脚本 ID 无效或重复（须为小写字母开头、仅含小写字母/数字/-，2~40 字）')
      }
      if (urls.has(source)) throw Error('重复的脚本文件链接')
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
        if (size > 256 * 1024) throw Error('脚本文件超过 256 KiB')
        chunks.push(chunk)
      }
      const bytes = Buffer.concat(chunks)
      if (!bytes.length) throw Error('脚本文件为空')
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      if (!NAMED_APPLY_RE.test(text)) throw Error('脚本缺少 ESM 具名导出 apply(ctx, config)')
      const sha256 = createHash('sha256').update(bytes).digest('hex')
      let mirror: string | undefined
      if (artifactsDir) {
        const mirrorName = sha256 + ext
        const tmp = join(artifactsDir, '.' + randomUUID())
        try {
          await writeFile(tmp, bytes)
          await rename(tmp, join(artifactsDir, mirrorName))
        } finally {
          await rm(tmp, { force: true })
        }
        mirror = 'artifacts/' + mirrorName
      }
      const name = extractExportString(text, 'name') || extractJsdocField(text, 'name') || id
      const description = (
        extractExportString(text, 'description') ||
        extractJsdocField(text, 'description') ||
        ''
      ).slice(0, 240)
      const version = (
        extractExportString(text, 'version') ||
        extractJsdocField(text, 'version') ||
        '1.0.0'
      ).slice(0, 40)
      const author = (
        extractExportString(text, 'author') ||
        extractJsdocField(text, 'author') ||
        owner ||
        ''
      ).slice(0, 64)
      const tags = extractExportTags(text)
      scripts.push({
        id,
        name,
        ...(description ? { description } : {}),
        ...(version ? { version } : {}),
        ...(author ? { author } : {}),
        ...(tags.length ? { tags } : {}),
        source,
        rawUrl,
        ...(mirror ? { mirror } : {}),
        size,
        sha256,
      })
      urls.add(source)
    } catch (error) {
      const reason = '脚本索引第 ' + (index + 1) + ' 行：' + (error as Error).message
      if (!failures) throw Error(reason)
      failures.push({ source, reason })
    }
  }
  return scripts
}
