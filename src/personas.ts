import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { MarketPersona } from './types.js'

export async function buildPersonas(directory: string, output: string) {
  const cards: (MarketPersona & { raw: string })[] = []
  await mkdir(join(output, 'artifacts'), { recursive: true })
  const files = await readdir(directory, { withFileTypes: true }).catch(error => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  for (const file of files.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!file.isFile() || !/^[a-z0-9_-]{1,40}\.md$/.test(file.name)) throw Error('无效的人格文件：' + file.name)
    const id = file.name.slice(0, -3)
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(id)) throw Error('系统保留文件名：' + id)
    const bytes = await readFile(join(directory, file.name))
    if (bytes.length > 256 * 1024) throw Error(file.name + ' 超过 256 KiB')
    const raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(raw)
    const name = header?.[1]?.match(/^name:[ \t]*(.+)$/m)?.[1]?.trim()
    if (!header || !name || !raw.slice(header[0].length).trim()) throw Error(file.name + ' 缺少 name 或人格正文')
    const intro = header[1]?.match(/^description:[ \t]*(.+)$/m)?.[1]?.trim()
    const description = (intro || raw.slice(header[0].length).trim().split(/\r?\n\s*\r?\n/)[0] || '').slice(0, 240)
    const tagLine = header[1]?.match(/^tags:[ \t]*(.+)$/m)?.[1]?.trim() || ''
    const tags = [...new Set(tagLine.replace(/^\[|\]$/g, '').split(/[,，]/).map(t => t.trim()).filter(Boolean))].slice(0, 12)
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    await writeFile(join(output, 'artifacts', sha256 + '.md'), bytes)
    cards.push({ id, name, description, tags, sha256, size: bytes.length, raw })
  }
  return cards
}
