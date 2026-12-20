import { useEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Moon,
  Sun,
  Search,
  X,
} from 'lucide-react'
import type { LandingData } from '../landing.js'
import { Card, Preview, searchText, type Item } from './Cards.js'

const markets = ['plugins', 'scripts', 'personas'] as const
type Market = (typeof markets)[number]
const labels = { plugins: '插件', scripts: '脚本', personas: '人格' }
const docs = 'https://aureth-labs.github.io/dsh-aurabot-qq-docs/'
const repo = 'https://github.com/aureth-labs/dsh-aurabot-qq-market-dev'

function matches(item: Item, words: string[]) {
  const owner = item.login?.toLowerCase() ?? ''
  const text = searchText(item).toLowerCase() + ' ' + owner
  return words.every((word) => {
    if (word.startsWith('@')) return owner.startsWith(word.slice(1))
    if (word.startsWith('author:')) return owner === word.slice(7).replace(/^@/, '')
    if (word.startsWith('service:') && 'artifact' in item)
      return item.provides?.some((name) => !word.slice(8) || name.toLowerCase() === word.slice(8))
    return text.includes(word)
  })
}

// 与 Harness 侧栏的 LivingEyes 共用相同的 40 × 40 眼睛坐标与 34 / 36 尺寸比例。
export function BrandIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="36"
      height="36"
      viewBox="0 0 36 36"
      aria-hidden="true"
    >
      <rect width="36" height="36" rx="12" fill="#3e599c" />
      <g fill="#fff" transform="translate(1 1) scale(.85)">
        <rect x="10.3" y="11.2" width="7.4" height="17" rx="3.7" />
        <rect x="22.3" y="11.2" width="7.4" height="17" rx="3.7" />
      </g>
    </svg>
  )
}

function ThemeSwitch() {
  const [dark, setDark] = useState<boolean>()
  useEffect(() => {
    const system = window.matchMedia('(prefers-color-scheme: dark)')
    const sync = () => setDark(system.matches)
    sync()
    system.addEventListener('change', sync)
    return () => system.removeEventListener('change', sync)
  }, [])
  useEffect(() => {
    if (dark !== undefined) document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
  }, [dark])
  return (
    <button
      className="theme"
      aria-label={dark ? '切换到浅色模式' : '切换到深色模式'}
      onClick={() => setDark(!dark)}
    >
      {dark ? <Sun size={19} /> : <Moon size={19} />}
    </button>
  )
}

function Catalog({
  data,
  market,
  active,
  mounted,
}: {
  data: LandingData
  market: Market
  active: boolean
  mounted: boolean
}) {
  const [category, setCategory] = useState('')
  const [recent, setRecent] = useState(false)
  const [terms, setTerms] = useState<string[]>([])
  const [draft, setDraft] = useState('')
  const [page, setPage] = useState(1)
  const input = useRef<HTMLInputElement>(null)
  const grid = useRef<HTMLDivElement>(null)
  const label = labels[market]
  const plugins = market === 'plugins'
  const items: Item[] = plugins ? data.cards : data[market]
  const categories = new Map<string, { label: string; count: number }>()
  for (const item of items) {
    const keys = 'categoryKeys' in item ? item.categoryKeys : item.tags
    for (const key of new Set(keys)) {
      const current = categories.get(key)
      if (current) current.count++
      else
        categories.set(key, {
          label: plugins ? (data.categories.find((c) => c.value === key)?.label ?? key) : key,
          count: 1,
        })
    }
  }
  const filters = [
    { value: '', label: '全部', count: items.length },
    ...Array.from(categories, ([value, c]) => ({ value, ...c })),
  ]
  const words = [...terms, draft].join(' ').toLowerCase().trim().split(/\s+/)
  const results = items.filter(
    (item) =>
      (!category || ('categoryKeys' in item ? item.categoryKeys : item.tags)?.includes(category)) &&
      matches(item, words),
  )
  const updated = (item: Item) => ('updatedAt' in item ? Date.parse(item.updatedAt) || 0 : 0)
  if (recent) results.sort((a, b) => updated(b) - updated(a))
  const pages = Math.ceil(results.length / data.pageSize)
  const start = (page - 1) * data.pageSize
  function search(value: string, chips = terms) {
    setPage(1)
    setDraft(value)
    setTerms(chips)
  }
  function clear() {
    search('', [])
    setCategory('')
    input.current?.focus()
  }
  function changePage(value: number) {
    setPage(value)
    grid.current?.scrollIntoView({ block: 'start' })
  }
  useEffect(() => {
    if (!active) return
    function shortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        input.current?.focus()
        input.current?.select()
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [active])
  return (
    <section id={market} hidden={mounted && !active} aria-label={label + '市场'}>
      <div className="heading">
        <div className="intro">
          <h1>社区{label}</h1>
          <span>共 {items.length} 项</span>
        </div>
        <div className="toolbar">
          <div className="search" role="search" onClick={() => input.current?.focus()}>
            <Search size={17} />
            {terms.map((term, i) => (
              <button
                key={term}
                aria-label={'移除 ' + term}
                onClick={() =>
                  search(
                    draft,
                    terms.filter((_, n) => n !== i),
                  )
                }
              >
                {term}
                <X size={13} />
              </button>
            ))}
            <input
              ref={input}
              type="text"
              inputMode="search"
              autoComplete="off"
              aria-label={'搜索' + label}
              placeholder={terms.length ? '继续筛选' : '搜索' + label}
              title={
                plugins
                  ? '可输入 author:作者 或 service:服务名，按回车组合筛选'
                  : '可输入作者、名称或标签'
              }
              value={draft}
              onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return
                const value = draft.trim()
                if (e.key === 'Enter' && value) search('', Array.from(new Set([...terms, value])))
                if (e.key === 'Backspace' && !draft) search('', terms.slice(0, -1))
                if (e.key === 'Escape') search('', draft ? terms : [])
              }}
            />

            {(draft || terms.length > 0) && (
              <button aria-label="清空搜索" onClick={() => search('', [])}>
                <X size={16} />
              </button>
            )}
          </div>
          <select
            className="mobile-category"
            aria-label="筛选分类"
            value={category}
            onChange={(e) => {
              setCategory(e.target.value)
              setPage(1)
            }}
          >
            {filters.map((c) => (
              <option key={c.value} value={c.value}>
                {c.value ? c.label : plugins ? '全部分类' : '全部标签'} ({c.count})
              </option>
            ))}
          </select>
          {plugins && (
            <select
              aria-label="排序"
              value={recent ? 'recent' : 'default'}
              onChange={(e) => {
                setRecent(e.target.value === 'recent')
                setPage(1)
              }}
            >
              <option value="default">默认排序</option>
              <option value="recent">最近更新</option>
            </select>
          )}
          <button
            className="refresh"
            title="刷新市场"
            aria-label="刷新市场"
            onClick={() => window.location.reload()}
          >
            <RefreshCw size={17} strokeWidth={2.4} />
          </button>
        </div>
      </div>
      <aside className="categories" aria-label={plugins ? '分类' : '标签'}>
        {filters.map((c) => (
          <button
            key={c.value}
            data-category={c.value}
            aria-pressed={category === c.value}
            onClick={() => {
              setCategory(c.value)
              setPage(1)
              if (grid.current && grid.current.getBoundingClientRect().top < 70)
                grid.current.scrollIntoView()
            }}
          >
            <span>{c.label}</span>
            <small>{c.count}</small>
          </button>
        ))}
      </aside>
      <div role="status" className="count">
        {results.length !== items.length && '找到 ' + results.length + ' 项'}
      </div>
      <div className="grid" ref={grid} key={page}>
        {(mounted ? results.slice(start, start + data.pageSize) : results).map((item) => (
          <Card
            key={item.id}
            item={item}
            recent={recent}
            filter={(term) => {
              search('', [term])
              setCategory('')
              input.current?.focus()
            }}
          />
        ))}
      </div>
      {!results.length && (
        <div className="empty">
          {items.length ? (
            <>
              <p>没有符合条件的{label}</p>
              <button onClick={clear}>清空筛选</button>
            </>
          ) : (
            '暂无' + label + '投稿'
          )}
        </div>
      )}
      {pages > 1 && (
        <nav className="pager" aria-label="翻页">
          <button disabled={page === 1} onClick={() => changePage(page - 1)} aria-label="上一页">
            <ChevronLeft />
          </button>
          {Array.from({ length: pages }, (_, i) => i + 1).map((n) =>
            n === 1 || n === pages || Math.abs(n - page) <= 1 ? (
              <button
                key={n}
                aria-current={page === n ? 'page' : undefined}
                onClick={() => changePage(n)}
              >
                {n}
              </button>
            ) : Math.abs(n - page) === 2 ? (
              <span key={n}>…</span>
            ) : null,
          )}
          <button
            disabled={page === pages}
            onClick={() => changePage(page + 1)}
            aria-label="下一页"
          >
            <ChevronRight />
          </button>
        </nav>
      )}
    </section>
  )
}

function Report({ data }: { data: LandingData }) {
  const [time, setTime] = useState(data.localTime)
  useEffect(() => {
    const stamp = new Date(data.generatedAt)
    if (Number.isFinite(stamp.getTime()))
      setTime(stamp.toLocaleString('zh-CN', { timeZoneName: 'short', hour12: false }))
  }, [data.generatedAt])
  return (
    <footer className="report">
      <div className="row">
        <div>
          索引更新于 <time dateTime={data.generatedAt}>{time}</time>
        </div>
        <a href={docs} target="_blank" rel="noreferrer">
          开发文档
        </a>
        <a href={repo} target="_blank" rel="noreferrer">
          GitHub
        </a>
        <a href="./market.json">market.json</a>
        <a href="./report.md">
          构建报告 <ArrowUpRight size={14} />
        </a>
      </div>
      {!data.failures.length && !data.renamed.length ? (
        <span className="report-clean">全部通过</span>
      ) : (
        <details className="report-block">
          <summary>
            跳过 {data.failures.length} 项 · 改名 {data.renamed.length} 项
          </summary>
          <table>
            <tbody>
              {data.failures.map((f, i) => (
                <tr key={i}>
                  <td>
                    <code>{f.id}</code>
                  </td>
                  <td>{f.reason}</td>
                  <td>
                    <a href={f.source} rel="noreferrer">
                      来源
                    </a>
                  </td>
                </tr>
              ))}
              {data.renamed.map((r, i) => (
                <tr key={'r' + i}>
                  <td>
                    <code>{r.from}</code>
                  </td>
                  <td>
                    <code>{r.to}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </footer>
  )
}

function BackToTop() {
  const [progress, setProgress] = useState(0)
  useEffect(() => {
    function update() {
      const max = document.documentElement.scrollHeight - innerHeight
      setProgress(max > 0 && scrollY > 350 ? Math.min(100, Math.round((100 * scrollY) / max)) : 0)
    }
    const observer = new ResizeObserver(update)
    observer.observe(document.body)
    window.addEventListener('scroll', update, { passive: true })
    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', update)
    }
  }, [])
  return progress ? (
    <button className="top" aria-label="回到顶部" onClick={() => window.scrollTo(0, 0)}>
      <ArrowUp size={16} />
      {progress}%
    </button>
  ) : null
}

export function App({ data }: { data: LandingData }) {
  const [hash, setHash] = useState<string>()
  useEffect(() => {
    function navigate() {
      setHash(location.hash)
      window.scrollTo({ top: 0, behavior: 'instant' })
    }
    navigate()
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])
  const [, name, id] = /^#(plugins|scripts|personas)(?:\/(.+))?$/.exec(hash ?? '') ?? []
  const market = name ?? 'plugins'
  const detail = market === 'personas' && data.personas.find((p) => p.id === id)
  return (
    <>
      <header>
        <div className="bar">
          <a href="#plugins" className="brand">
            <BrandIcon />
            AuraBot <small>Market</small>
          </a>
          <nav aria-label="市场切换">
            {markets.map((m) => (
              <a key={m} href={'#' + m} aria-current={market === m ? 'page' : undefined}>
                {labels[m] + '市场'}
              </a>
            ))}
          </nav>
          <div className="links">
            <a
              className="submit"
              href={docs + 'dev/market-publish'}
              target="_blank"
              rel="noreferrer"
            >
              投稿指南
            </a>
            <ThemeSwitch />
          </div>
        </div>
      </header>
      <div className="wrap">
        {detail && <Preview key={detail.id} item={detail} />}
        <main hidden={!!detail}>
          {markets.map((m) => (
            <Catalog
              key={m}
              data={data}
              market={m}
              active={!detail && market === m}
              mounted={hash !== undefined}
            />
          ))}
        </main>
        <Report data={data} />
      </div>
      <BackToTop />
    </>
  )
}
