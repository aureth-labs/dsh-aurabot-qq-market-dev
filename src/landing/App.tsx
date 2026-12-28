import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Search,
  X,
} from 'lucide-react'
import { reveal, stopPalette } from './motion.js'
import { BuildReport } from './BuildReport.js'
import type { LandingData } from '../landing.js'
import { Artwork, MarketMark, ThemeSwitch, useMarketTheme } from './Artwork.js'
import { Button, EmptyState, FieldControl, FlowNumber, LinkButton, SegmentedControl, Select, useSegmentTrack } from './canvas.js'
import { Card, Preview, searchText, type Item } from './Cards.js'

declare const marketHost: string | null
const routePattern = /^#(plugins|scripts|personas)(?:\/([^?]+))?(?:\?(.*))?$/
type Navigate = (hash: string, replace?: boolean) => void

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

export function Favicon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 40 40" fill="#0964e5" aria-hidden="true">
      <path fillRule="evenodd" d=" M3 23C3 15.8 8.6 11.6 15.2 11.6C22.9 11.6 24.9 18.3 29.9 18.7 C29.9 16.7 29.6 15.5 28.1 14.8C24.6 13.3 23.1 10.4 23.2 7.5 Q23.2 6.4 24.3 6.6C27.6 7.1 29.5 8.6 30.5 10.7 C31.4 7.8 33.7 5.4 36.8 4.6Q38 4.3 38 5.6C38 10.1 36.4 13.3 32.9 15 C34.4 26.5 27.2 33.3 15.8 33.3Q14 33.3 12.3 33L6.1 35.9 Q4.6 36.6 4.9 34.9L6 30.1Q3 27.3 3 23Z M8.6 20a1.75 1.75 0 0 1 3.5 0v2.5a1.75 1.75 0 0 1-3.5 0Z M16 20a1.75 1.75 0 0 1 3.5 0v2.5a1.75 1.75 0 0 1-3.5 0Z M16 29.7Q25.4 29.7 29.2 22.1Q29.6 21.1 28.6 21.9Q23.7 26.4 16 28.7Q14.8 29.2 16 29.7Z" />
      <path d="M12.8 2.4Q13.3 1.2 13.8 2.4Q14.6 4.7 17 5.3Q18.1 5.8 17 6.3Q14.6 7 13.8 9.2Q13.3 10.4 12.8 9.2Q12 7 9.6 6.3Q8.5 5.8 9.6 5.3Q12 4.7 12.8 2.4Z" />
    </svg>
  )
}

const tabs = markets.map(value => ({ value, label: labels[value] + '市场', controls: value }))
const sortOptions = [{ value: 'recent', label: '最近更新' }, { value: 'default', label: '默认排序' }]

function Catalog({
  data,
  market,
  active,
  query,
  navigate,
  mounted,
}: {
  data: LandingData
  market: Market
  active: boolean
  query: string
  navigate: Navigate
  mounted: boolean
}) {
  const params = new URLSearchParams(query)
  const recent = params.get('sort') !== 'default'
  const terms = Array.from(new Set(params.getAll('term')))
  const draft = params.get('q') ?? ''
  function filter(patch: Record<string, string>, chips = terms, replace = true) {
    params.delete('term')
    for (const term of chips) params.append('term', term)
    for (const [key, value] of Object.entries(patch)) {
      if (value) params.set(key, value)
      else params.delete(key)
    }
    navigate('#' + market + (params.size ? '?' + params : ''), replace)
  }
  // A card action needs the latest query, but changing the query shouldn't
  // rebuild every unchanged card or a hidden market.
  const latest = useRef(filter)
  useLayoutEffect(() => { latest.current = filter })
  const input = useRef<HTMLInputElement>(null)
  const filterBy = useCallback((term: string) => {
    latest.current({ q: '', category: '', page: '' }, [term])
    input.current?.focus()
  }, [])
  const grid = useRef<HTMLDivElement>(null)
  const label = labels[market]
  const plugins = market === 'plugins'
  const items: Item[] = plugins ? data.cards : data[market]
  const categories = new Map<string, { label: string; count: number }>()
  for (const item of items) {
    const keys = 'categoryKeys' in item ? item.categoryKeys : []
    for (const key of new Set(keys)) {
      const current = categories.get(key)
      if (current) current.count++
      else
        categories.set(key, {
          label: data.categories.find((c) => c.value === key)?.label ?? key,
          count: 1,
        })
    }
  }
  const filters = [
    { value: '', label: '全部', count: items.length },
    ...Array.from(categories, ([value, c]) => ({ value, ...c })),
  ]
  const category = filters.find(c => c.value === params.get('category'))?.value ?? ''
  const track = useSegmentTrack(category, active, filters.map(c => c.value).join('\n'))
  const words = [...terms, draft].join(' ').toLowerCase().trim().split(/\s+/)
  const results = items.filter(
    (item) =>
      (!category || ('categoryKeys' in item && item.categoryKeys.some(key => key === category))) &&
      matches(item, words),
  )
  const updated = (item: Item) => Date.parse(item.updatedAt || '') || 0
  if (recent) results.sort((a, b) => updated(b) - updated(a))
  const pages = Math.ceil(results.length / data.pageSize)
  const page = Math.max(1, Math.min(pages, Math.floor(Number(params.get('page'))) || 1))
  useLayoutEffect(() => {
    if (!active || !mounted) return
    return reveal(grid.current?.parentElement ?? null, '.intro,.grid > .card > .info,.ui-est,.pager')
  }, [active, mounted, category, page, recent])
  const start = (page - 1) * data.pageSize
  function search(value: string, chips = terms) {
    filter({ q: value, page: '' }, chips)
  }
  function clear() {
    filter({ q: '', category: '', page: '' }, [])
    input.current?.focus()
  }
  function changePage(value: number) {
    filter({ page: value === 1 ? '' : String(value) }, terms, false)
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
    <section role="tabpanel" id={market} hidden={mounted && !active} aria-label={label + '市场'}>
      <div className="heading">
        <div className="intro">
          <h1>社区{label}</h1>
          <span aria-live="polite">{results.length === items.length ? '共 ' : '找到 '}
            {mounted ? <FlowNumber value={results.length} /> : items.length} 项</span>
        </div>
        <div className="toolbar">
          <div className="search ab-market-search" role="search" onClick={() => input.current?.focus()}>
            <Search size={17} />
            {terms.map((term, i) => (
              <Button variant="plain"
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
              </Button>
            ))}
            <FieldControl
              elementRef={input}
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
              <Button variant="plain" aria-label="清空搜索" onClick={() => search('', [])}>
                <X size={16} />
              </Button>
            )}
          </div>
          {market !== 'personas' && (
            <div className="mobile-category">
              <Select ariaLabel="筛选分类" value={category}
                options={filters.map(c => ({ value: c.value, label: (c.value ? c.label : '全部分类') + ' (' + c.count + ')' }))}
                onChange={value => { filter({ category: value, page: '' }, terms, false) }} />
            </div>
          )}
          <Select ariaLabel="排序" value={recent ? 'recent' : 'default'} options={sortOptions}
            onChange={value => { filter({ sort: value === 'recent' ? '' : value, page: '' }) }} />
          <Button variant="plain"
            className="refresh"
            title="刷新市场"
            aria-label="刷新市场"
            onClick={() => window.location.reload()}
          >
            <RefreshCw size={17} strokeWidth={2.4} />
          </Button>
        </div>
      </div>
      {market !== 'personas' && <aside ref={track} className="categories ab-market-filters" aria-label="分类" data-ui="segments" data-sliding>
        {filters.map((c) => (
          <Button variant="plain"
            key={c.value}
            data-category={c.value}
            aria-pressed={category === c.value}
            onClick={() => {
              filter({ category: c.value, page: '' }, terms, false)
              if (grid.current && grid.current.getBoundingClientRect().top < 70)
                grid.current.scrollIntoView()
            }}
          >
            <span>{c.label}</span>
            <small>{mounted ? <FlowNumber value={c.count} /> : c.count}</small>
          </Button>
        ))}
      </aside>}
      <div className="grid ab-market-grid" ref={grid}>
        {(mounted ? results.slice(start, start + data.pageSize) : results).map((item) => (
          <Card
            key={item.id}
            item={item}
            filter={filterBy}
          />
        ))}
      </div>
      {!results.length && (
        <EmptyState title={items.length ? '没有符合条件的' + label : '暂无' + label + '投稿'}
          action={items.length ? <Button onClick={clear}>清空筛选</Button> : null} />
      )}
      {pages > 1 && (
        <nav className="pager ab-market-pager" aria-label="翻页">
          <Button variant="plain" disabled={page === 1} onClick={() => changePage(page - 1)} aria-label="上一页">
            <ChevronLeft />
          </Button>
          {Array.from({ length: pages }, (_, i) => i + 1).map((n) =>
            n === 1 || n === pages || Math.abs(n - page) <= 1 ? (
              <Button variant="plain"
                key={n}
                aria-current={page === n ? 'page' : undefined}
                onClick={() => changePage(n)}
              >
                {n}
              </Button>
            ) : Math.abs(n - page) === 2 ? (
              <span key={n}>…</span>
            ) : null,
          )}
          <Button variant="plain"
            disabled={page === pages}
            onClick={() => changePage(page + 1)}
            aria-label="下一页"
          >
            <ChevronRight />
          </Button>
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
        <a href="./report.html" target="_blank" rel="noreferrer">
          构建报告 <ArrowUpRight size={14} />
        </a>
      </div>
      {!data.failures.length && !data.renamed.length ? (
        <span className="report-clean">全部通过</span>
      ) : (
        <details className="report-block">
          <summary>
            跳过 {data.failures.filter(f => !f.recovered).length} 项 · 保留 {data.failures.filter(f => f.recovered).length} 项 · 改名 {data.renamed.length} 项
          </summary>
          <table>
            <tbody>
              {data.failures.map((f, i) => (
                <tr key={i}>
                  <td>
                    <code>{f.id}</code>
                  </td>
                  <td>{f.recovered && '沿用上次记录 · '}{f.reason}</td>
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
    let frame = 0
    function schedule() {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; update() })
    }
    const observer = new ResizeObserver(schedule)
    observer.observe(document.body)
    window.addEventListener('scroll', schedule, { passive: true })
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', schedule)
    }
  }, [])
  return progress ? (
    <Button variant="plain" className="top" aria-label="回到顶部" onClick={() => window.scrollTo(0, 0)}>
      <ArrowUp size={16} />
      <FlowNumber value={progress + '%'} />
    </Button>
  ) : null
}

const CatalogPanel = memo(Catalog)
const Footer = memo(Report)

export function App({ data }: { data: LandingData }) {
  return data.reportOnly ? <BuildReport data={data} /> : <MarketApp data={data} />
}

function MarketApp({ data }: { data: LandingData }) {
  const appearance = useMarketTheme()
  const [hash, setHash] = useState<string>()
  const last = useRef(new Map<string, string>())
  const navigate = useCallback((next: string, replace = false, fromHost = false) => {
    const route = routePattern.exec(next)
    if (!route) return
    if (!route[2]) last.current.set(route[1]!, next)
    if (next !== location.hash) {
      if (marketHost || replace) history.replaceState(null, '', next)
      else history.pushState(null, '', next)
      if (marketHost && !fromHost)
        parent.postMessage({ type: 'aurabot:navigate', hash: next, replace }, marketHost)
    }
    stopPalette()
    setHash(next)
    if (!replace) window.scrollTo({ top: 0, behavior: 'instant' })
  }, [])
  useEffect(() => {
    function restore() {
      navigate(routePattern.test(location.hash) ? location.hash : '#plugins', true, true)
    }
    function receive(event: MessageEvent) {
      if (event.source !== parent || event.origin !== marketHost ||
          event.data?.type !== 'aurabot:host' || typeof event.data.hash !== 'string') return
      navigate(event.data.hash, true, true)
    }
    function follow(event: MouseEvent) {
      if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const link = (event.target as Element).closest('a')?.getAttribute('href')
      if (link && routePattern.test(link)) {
        event.preventDefault()
        navigate(link === '#personas' ? last.current.get('personas') ?? link : link)
      }
    }
    restore()
    document.addEventListener('click', follow)
    window.addEventListener('hashchange', restore)
    window.addEventListener('popstate', restore)
    window.addEventListener('message', receive)
    if (marketHost) parent.postMessage({ type: 'aurabot:ready' }, marketHost)
    return () => {
      document.removeEventListener('click', follow)
      window.removeEventListener('hashchange', restore)
      window.removeEventListener('popstate', restore)
      window.removeEventListener('message', receive)
    }
  }, [navigate])
  const [, name, id, query] = routePattern.exec(hash ?? '') ?? []
  const market = name ?? 'plugins'
  const detail = market === 'personas' && data.personas.find((p) => p.id === id)
  return (
    <>
      <Artwork theme={appearance.theme} />
      <header>
        <div className="bar">
          <a href="#plugins" className="brand">
            <MarketMark theme={appearance.theme} />
            AuraBot <small>Market</small>
          </a>
          <nav aria-label="市场切换">
            {hash === undefined ? tabs.map(tab => (
              <a key={tab.value} href={'#' + tab.value}>{tab.label}</a>
            )) : <SegmentedControl kind="tabs" fullWidth options={tabs} value={market}
              aria-label="市场切换" onChange={value => {
                navigate(last.current.get(value) ?? '#' + value)
              }} />}
          </nav>
          <div className="links">
            <LinkButton
              className="submit"
              href={docs + 'dev/market-publish'}
              target="_blank"
              rel="noreferrer"
            >
              投稿指南
            </LinkButton>
            {!appearance.hosted && <ThemeSwitch {...appearance} />}
          </div>
        </div>
      </header>
      <div className="wrap" id="aurabot-content">
        {detail && <Preview key={detail.id} item={detail} />}
        <main className="ab-view ab-market" hidden={!!detail}>
          {markets.map((m) => (
            <CatalogPanel
              key={m}
              data={data}
              market={m}
              active={!detail && market === m}
              query={market === m ? query ?? '' : ''}
              navigate={navigate}
              mounted={hash !== undefined}
            />
          ))}
        </main>
        <Footer data={data} />
      </div>
      <BackToTop />
    </>
  )
}
