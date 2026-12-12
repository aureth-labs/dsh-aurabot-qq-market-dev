import { readFileSync } from 'node:fs'
import Mustache from 'mustache'
import { asRawView, type BuildResult } from './build.js'
import type { MarketEntry } from './types.js'

const CATEGORY_LABEL: Record<string, string> = {
  adapter: '适配器',
  platform: '平台',
  social: '社交',
  creative: '创作',
  desktop: '桌面',
  manage: '管理',
  tool: '工具',
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

const TIME_ZONE = 'Asia/Shanghai'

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
  const badges = [...(entry.kind === 'service' ? ['服务'] : []), ...entry.capabilities, ...entry.platforms]
  const search = [
    entry.displayName,
    entry.id,
    entry.name,
    entry.owner,
    entry.description,
    categoryLabel,
    entry.category,
    entry.kind,
    ...badges,
    entry.verified ? '已审核 verified' : '',
  ]
    .join(' ')
    .toLowerCase()
  return {
    ...entry,
    search,
    categoryLabel,
    initial: categoryLabel.slice(0, 1),
    badges,
    ownerLower: entry.owner.toLowerCase(),
    size: formatSize(entry.artifact.size),
  }
}

export function renderLanding({ index, failures, renamed }: BuildResult): string {
  const personas = (index.personas ?? []).map((card) => ({
    ...card,
    referenceImages: [...new Set(card.referenceImages?.map(asRawView))],
  }))
  const scripts = (index.scripts ?? []).map((item) => ({
    ...item,
    sizeLabel: formatSize(item.size),
  }))
  const count = index.entries.length
  return Mustache.render(template, {
    style,
    script,
    count,
    personas,
    scripts,
    scriptCount: scripts.length,
    pageSize: PAGE_SIZE,
    pages: Math.max(1, Math.ceil(count / PAGE_SIZE)),
    generatedAt: index.generatedAt,
    localTime: formatTime(index.generatedAt),
    cards: index.entries.map(cardView),
    failureCount: failures.length,
    failures: failures.map((row) => ({ ...row, id: row.id ?? '—' })),
    renameCount: renamed.length,
    renamed,
    clean: !failures.length && !renamed.length,
  })
}
