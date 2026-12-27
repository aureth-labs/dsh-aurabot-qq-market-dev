import { createHash } from 'node:crypto'
import { asRawView } from './build.js'

const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/

// The review job must reserve the same IDs as the builder, including custom IDs
// and names derived from non-ASCII Markdown filenames, without fetching bodies.
export function fileIdentity(value: string, kind: '脚本' | '人格') {
  const entry = /^["{]/.test(value) ? JSON.parse(value) : value
  const url = new URL(typeof entry === 'string' ? entry : entry?.url)
  const script = kind === '脚本'
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !['github.com', 'raw.githubusercontent.com'].includes(url.hostname))
    throw Error('需要公开的 GitHub ' + (script ? 'JavaScript' : 'Markdown') + ' 文件链接')
  url.search = url.hash = ''
  const raw = asRawView(url.href)
  const ext = script ? (/\.mjs$/i.test(raw) ? '.mjs' : '.js') : '.md'
  if (!/^https:\/\/raw\.githubusercontent\.com\/[\w.-]+\/[\w.-]+\/[^/]+\/.+/i.test(raw) ||
      !raw.toLowerCase().endsWith(ext))
    throw Error(script ? '链接必须指向 .js 或 .mjs 文件' : '链接必须指向 .md 文件')
  const source = raw.replace(/^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\//, 'https://github.com/$1/$2/blob/')
  const filename = decodeURIComponent(url.pathname.split('/').at(-1)!).slice(0, -ext.length)
  if (!filename.trim() || /[\x00-\x1f/\\]/.test(filename)) throw Error('文件名无效')
  const slug = filename.toLowerCase()
  const valid = (id: string) => !reserved.test(id) &&
    (script ? /^[a-z][a-z0-9-]{1,39}$/.test(id) : /^[a-z0-9_-]{1,40}$/.test(id))
  const id: string = typeof entry === 'object' && entry.id !== undefined ? entry.id
    : script || valid(slug) ? slug : 'card-' + createHash('sha256').update(source).digest('hex').slice(0, 16)
  if (typeof id !== 'string' || !valid(id)) throw Error(kind + ' ID 无效或重复，请检查文件名和 id')
  return { id, raw, source, filename, ext, owner: url.pathname.split('/')[1] }
}
