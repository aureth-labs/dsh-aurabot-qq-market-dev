import { readFileSync } from 'node:fs'
import Mustache from 'mustache'
import type { BuildResult } from './build.js'
import type { MarketEntry, MarketPersona } from './types.js'

const CATEGORY_LABEL: Record<string, string> = {
  adapter: '适配器',
  platform: '平台',
  social: '社交',
  creative: '创作',
  desktop: '桌面',
  manage: '管理',
  tool: '工具',
}

/** 20018 → 19.6 KB。卡片上只留一位小数，太精确没意义。 */
function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/**
 * 时间戳按 UTC+8 出静态版本；浏览器有 JS 时会换成访问者本机时区（见 market.js）。
 * 两个分支共用这套拼法，保证「2026-11-25 20:57:35 (GMT+8)」这种形状一致。
 */
const TIME_ZONE = 'Asia/Shanghai'

/** 每页多少个。列数交给 CSS 自动排，所以这里只管「一页装多少张卡」。 */
const PAGE_SIZE = 24

function clockParts(date: Date, timeZone?: string): Record<string, string> {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    ...(timeZone ? { timeZone } : {}),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'shortOffset',
  })
  const parts: Record<string, string> = {}
  for (const part of formatter.formatToParts(date)) parts[part.type] = part.value
  return parts
}

function formatTime(iso: string, timeZone: string = TIME_ZONE): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  const p = clockParts(date, timeZone)
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second} (${p.timeZoneName ?? ''})`
}

const asset = (name: string) => readFileSync(new URL('./landing/' + name, import.meta.url), 'utf8')
const template = asset('index.html')
const style = asset('market.css') + '\n' + asset('personas.css')
const script = asset('market.js')

function cardView(entry: MarketEntry) {
  const categoryLabel = CATEGORY_LABEL[entry.category] ?? entry.category
  const badges = [...entry.capabilities, ...entry.platforms]
  const search = [entry.displayName, entry.id, entry.name, entry.owner, entry.description,
    categoryLabel, entry.category, ...badges, entry.verified ? '已审核 verified' : ''].join(' ').toLowerCase()
  return { ...entry, search, categoryLabel, initial: categoryLabel.slice(0, 1), badges,
    ownerLower: entry.owner.toLowerCase(), size: formatSize(entry.artifact.size) }
}

/** Pages and downloadable releases both serve a self-contained, server-rendered page. */
export function renderLanding({ index, failures, renamed }: BuildResult, personas: (MarketPersona & { raw: string })[] = []): string {
  const count = index.entries.length
  return Mustache.render(template, {
    style, script, count, personas: personas.map(p => ({ ...p, downloadLabel: p.downloads?.toLocaleString('zh-CN'),
      fileUrl: p.downloadUrl || './artifacts/' + p.sha256 + '.md' })),
    personaTags: [...new Set(personas.flatMap(p => p.tags ?? []))], pageSize: PAGE_SIZE, pages: Math.max(1, Math.ceil(count / PAGE_SIZE)),
    generatedAt: index.generatedAt, localTime: formatTime(index.generatedAt), cards: index.entries.map(cardView),
    failureCount: failures.length, failures: failures.map(row => ({ ...row, id: row.id ?? '—' })),
    renameCount: renamed.length, renamed, clean: !failures.length && !renamed.length,
  })
}
