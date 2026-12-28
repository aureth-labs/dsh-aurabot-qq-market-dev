import { reveal } from './motion.js'
import { useSegmentTrack, FlowNumber } from './canvas.js'
import { useState, useLayoutEffect, useRef } from 'react'
import { ArrowUpRight, CheckCircle2, CircleAlert, Clock3, FileText, Search } from 'lucide-react'
import type { LandingData } from '../landing.js'
import { Artwork, MarketMark, ThemeSwitch, useMarketTheme } from './Artwork.js'

type Row = { status: string; id: string; kind: string; source: string; reason: string; advice?: string }

export function BuildReport({ data }: { data: LandingData }) {
  const appearance = useMarketTheme()
  const issues: Row[] = data.failures.map(f => ({
    ...f, kind: f.kind ?? '插件', status: f.recovered ? '已保留' : '已跳过',
    id: f.id === '—' ? f.source.split('/').slice(-2).join('/') : f.id,
  }))
  const catalog: Row[] = [
    ...data.cards.map(item => ({ ...item, kind: '插件', name: item.displayName })),
    ...data.scripts.map(item => ({ ...item, kind: '脚本' })),
    ...data.personas.map(item => ({ ...item, kind: '人格' })),
  ].filter(item => !issues.some(f => f.status === '已保留' && f.source === item.source))
    .map(item => ({ status: '已收录', id: item.id, source: item.source, kind: item.kind,
      reason: item.name + ('version' in item && item.version ? ' · v' + item.version : '') }))
  const changes: Row[] = [
    ...data.renamed.map(r => ({ status: '已改名', id: r.from, kind: '插件', reason: '新 ID 为 ' + r.to, source: '' })),
    ...data.removed.map(id => ({ status: '已移除', id, kind: '收录表', reason: '本次收录表中已移除此来源', source: '' })),
  ]
  const groups = { '需关注': issues, '收录清单': catalog, '收录变动': changes }
  const [tab, setTab] = useState<keyof typeof groups>(issues.length ? '需关注' : '收录清单')
  const [query, setQuery] = useState('')
  const rows = groups[tab].filter(row =>
    [row.id, row.kind, row.source, row.status, row.reason].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  const track = useSegmentTrack(tab, true, 'audit')
  const list = useRef<HTMLElement>(null)
  useLayoutEffect(() => reveal(list.current, '.audit-item,.audit-empty'), [tab])
  const held = issues.filter(f => f.status === '已保留').length
  const blocked = data.blocked.length > 0
  const counts = [['插件', data.cards.length], ['脚本', data.scripts.length], ['人格', data.personas.length],
    ['沿用上次记录', held], ['跳过', issues.length - held]] as const
  return <>
    <Artwork theme={appearance.theme} />
    <header><div className="bar audit-bar">
      <a className="brand" href={blocked ? 'https://aureth-labs.github.io/dsh-aurabot-qq-market-dev/' : './index.html'}>
        <MarketMark theme={appearance.theme} />AuraBot <small>Market</small>
      </a>
      <div className="links"><a href="./report.md"><FileText size={16} /> Markdown</a><ThemeSwitch {...appearance} /></div>
    </div></header>
    <main className="wrap audit">
      <div className="audit-title">
        <h1>市场构建报告</h1>
        <span className={blocked || issues.length ? 'audit-alert' : ''}>
          {blocked || issues.length ? <CircleAlert size={17}/> : <CheckCircle2 size={17}/>}
          {blocked ? '已阻止发布' : issues.length ? '部分条目异常' : '校验通过'}
        </span>
      </div>
      <time dateTime={data.generatedAt}>{data.localTime}</time>
      {blocked && <div className="audit-stop" role="alert">已保留上次发布的索引。{data.blocked.join('。')}</div>}
      <div className="audit-stats">{counts.map(([name, count]) =>
        <div key={name}><span>{name}</span><strong>{count}</strong></div>)}</div>
      <div className="audit-tools">
        <nav ref={track} data-ui="segments" data-sliding aria-label="报告筛选">{(Object.keys(groups) as Array<keyof typeof groups>).map(name =>
          <button type="button" key={name} aria-pressed={tab === name} onClick={() => setTab(name)}>
            {name} <b>{groups[name].length}</b>
          </button>)}</nav>
        <label><Search size={16}/><input type="search" aria-label="搜索构建报告" placeholder="搜索名称、作者或错误" value={query}
          onChange={event => setQuery(event.target.value)} />
          <span aria-live="polite"><FlowNumber value={rows.length} /> 项</span>
        </label>
      </div>
      <section ref={list} aria-label={tab} className="audit-list">
        {!rows.length && <p className="audit-empty">{query ? '没有匹配的条目' : '此分类暂无记录'}</p>}
        {rows.map((row, index) => <div key={row.source + index} className="audit-item">
          <span className={row.status === '已跳过' ? 'audit-alert' : ''}>
            {row.status === '已跳过' ? <CircleAlert size={16}/> : row.status === '已保留' ? <Clock3 size={16}/> : <CheckCircle2 size={16}/>}
            {row.status}
          </span>
          <div><h2>{row.id} <small>{row.kind}</small></h2>
            <p>{row.reason}</p>{row.advice && <p className="audit-advice">{row.advice}</p>}
          </div>
          {/^https:\/\//i.test(row.source) && <a href={row.source} target="_blank" rel="noreferrer">查看来源 <ArrowUpRight size={15}/></a>}
        </div>)}
      </section>
    </main>
  </>
}
