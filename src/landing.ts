import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { App, Favicon } from './landing/App.js'
import { asRawView, type BuildResult } from './build.js'
import { categoryOf } from './types.js'
import type { MarketEntry } from './types.js'
import { remedy } from './report.js'
import { packageSource } from './plugin-links.js'

const CATEGORY_LABEL = { tool: '工具', social: '互动服务', prompt: '提示词' } as const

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
const style = [asset('market.css'), asset('market-details.css'), asset('console.css'), asset('canvas.css'), asset('motion.css')].join('\n')
const script = asset('market.js')

const CAPABILITY_LABEL: Record<string, string> = {
  network: '联网',
  filesystem: '读写本机文件',
  process: '启动其他程序',
  'dynamic-code': '动态执行代码',
  'plugin-config': '读写插件配置（含账号 Cookie）',
  'plugin-internals': '使用插件内部接口',
}

function publisher(item: { author?: string; owner?: string; source: string }) {
  const repo = /^https:\/\/(?:github\.com|raw\.githubusercontent\.com)\/([^/]+)\//i.exec(
    item.source,
  )
  for (const candidate of [item.author, item.owner, repo?.[1]]) {
    const login = candidate?.trim().replace(/^@/, '')
    if (login && /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/i.test(login)) {
      return { login, initial: login.charAt(0).toUpperCase() }
    }
  }
  return {}
}

function cardView(entry: MarketEntry) {
  const category = categoryOf(entry.category, entry.kind)
  const categoryLabel = CATEGORY_LABEL[category]
  const permissions = entry.capabilities.map((key) => CAPABILITY_LABEL[key] ?? key).join('、')
  const platforms = entry.platforms.map((name) => (name === '*' ? '全平台' : name))
  const search = [
    entry.displayName,
    entry.id,
    entry.name,
    entry.owner,
    entry.author,
    entry.description,
    categoryLabel,
    entry.category,
    entry.kind,
    entry.category === 'social' ? '社交' : '',
    permissions,
    ...entry.capabilities,
    ...entry.platforms,
    ...platforms,
    entry.verified ? '已审核 verified' : '',
  ].join(' ')
  return {
    ...entry,
    ...publisher(entry),
    platforms,
    search,
    categoryLabel,
    permissions,
    categoryKeys: [category],
    size: formatSize(entry.artifact.size),
  }
}

function prepare({ index, failures, renamed, blocked, removed }: BuildResult, reportOnly: boolean) {
  const personas = (index.personas ?? []).map((card) => ({
    ...card,
    ...publisher(card),
    referenceImages: [...new Set(card.referenceImages?.map(asRawView))],
  }))
  const scripts = (index.scripts ?? []).map((item) => ({
    ...item,
    ...publisher(item),
    categoryKeys: [categoryOf(item.category)],
    categoryLabel: CATEGORY_LABEL[categoryOf(item.category)],
    sizeLabel: formatSize(item.size),
  }))
  const bySource = new Map<string, MarketEntry[]>()
  for (const entry of index.entries) {
    const source = packageSource(entry.source)
    if (!source) continue
    const keys = [source.repository]
    if (source.path) keys.push(source.repository + '/' + source.path)
    for (const key of keys) {
      const matches = bySource.get(key) ?? []
      matches.push(entry)
      bySource.set(key, matches)
    }
  }
  function dependenciesOf(entry: MarketEntry) {
    const result = new Map<string, { id: string; name: string; problem?: string }>()
    for (const link of entry.requiredPlugins ?? []) {
      const source = packageSource(link)
      if (!source) continue
      const key = source.repository + (source.path ? '/' + source.path : '')
      const matches = bySource.get(key)
      if (matches?.length === 1 && matches[0]) {
        const match = matches[0]
        result.set(match.id, {
          id: match.id, name: match.displayName || match.name,
          ...(match.id === entry.id && { problem: '插件不能依赖自身' }),
        })
      } else {
        result.set(key, {
          id: key, name: source.path.split('/').at(-2) || source.repository,
          problem: matches?.length ? '仓库包含多个插件，请指定 package.json' : '市场尚未收录此依赖',
        })
      }
    }
    return [...result.values()]
  }
  const cards = index.entries.map(entry => ({
    ...cardView(entry),
    dependencies: dependenciesOf(entry),
  }))

  return {
    personas,
    scripts,
    categories: Object.entries(CATEGORY_LABEL).map(([value, label]) => ({ value, label })),
    pageSize: PAGE_SIZE,
    generatedAt: index.generatedAt,
    localTime: formatTime(index.generatedAt),
    cards,
    reportOnly,
    blocked: blocked ?? [],
    removed: removed ?? [],
    failures: failures.map((row) => ({
      ...row, id: row.id ?? '—', advice: remedy(row.reason, row.recovered),
    })),
    renamed,
  }
}

export type LandingData = ReturnType<typeof prepare>

export function renderLanding(result: BuildResult, reportOnly = false): string {
  const data = prepare(result, reportOnly)
  const slots = {
    style,
    icon: encodeURIComponent(renderToString(createElement(Favicon))),
    app: renderToString(createElement(App, { data })),
    data: JSON.stringify(data).replaceAll('<', '\\u003c'),
    script: script.replace(/<\/script/gi, '<\\/script'),
  }
  const html = reportOnly ? template.replace('<title>AuraBot 插件市场</title>', '<title>构建报告 · AuraBot 市场</title>') : template
  return html.replace(
    /\{\{(style|icon|app|data|script)\}\}/g,
    (_, key: keyof typeof slots) => slots[key],
  )
}
