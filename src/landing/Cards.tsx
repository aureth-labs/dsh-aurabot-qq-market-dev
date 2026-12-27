import { useEffect, useState, type MouseEvent } from 'react'
import { Code2, ChevronDown, Tag, ArrowLeft, Download, Bot } from 'lucide-react'
import { Button, LinkButton, Surface } from './canvas.js'
import type { LandingData } from '../landing.js'

type Persona = LandingData['personas'][number]
export type Item = LandingData['cards'][number] | LandingData['scripts'][number] | Persona

export function searchText(item: Item) {
  if ('search' in item) return item.search
  return (
    [
      item.id,
      item.name,
      item.description,
      'author' in item ? item.author : '',
      ...(item.tags ?? []),
    ]
      .filter(Boolean)
      .join(' ') + ' '
  )
}

async function readPersona(item: Persona, signal: AbortSignal) {
  const response = await fetch(item.rawUrl, { signal, credentials: 'omit', redirect: 'error' })
  if (!response.ok) throw Error('HTTP ' + response.status)
  const bytes = await response.arrayBuffer()
  if (bytes.byteLength !== item.size) throw Error('文件大小与索引不符')
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  const hex = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')
  if (hex !== item.sha256) throw Error('文件内容与索引不符')
  return bytes
}

function DownloadLink({ item }: { item: Item }) {
  const props =
    'artifact' in item
      ? {
          href: item.artifact.mirror ? './' + item.artifact.mirror : item.artifact.url,
          download: item.name + '-' + item.version + '.zip',
          label: '下载',
        }
      : 'sizeLabel' in item
        ? {
            href: item.mirror ? './' + item.mirror : item.rawUrl,
            download: item.id + '.js',
            label: '下载',
          }
        : { href: item.rawUrl, download: item.id + '.md', label: '下载文件' }
  const [busy, setBusy] = useState(false)
  async function download(event: MouseEvent) {
    if (
      !('referenceImages' in item) ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      event.shiftKey
    )
      return
    event.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      const bytes = await readPersona(item, AbortSignal.timeout(20000))
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob([bytes], { type: 'text/markdown;charset=utf-8' }))
      link.download = item.id + '.md'
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    } catch (error) {
      window.alert('下载失败，' + String(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <LinkButton
      className="download"
      href={props.href}
      download={props.download}
      onClick={download}
      aria-busy={busy}
    >
      <Download size={14} />
      {busy ? '校验中' : props.label}
    </LinkButton>
  )
}

function Gallery({ item }: { item: Persona }) {
  return (
    <div className="gallery">
      {item.referenceImages.map((src) => (
        <img
          key={src}
          src={src}
          alt={item.name + '人设参考图'}
          loading="lazy"
          referrerPolicy="no-referrer"
        />
      ))}
    </div>
  )
}

export function Preview({ item }: { item: Persona }) {
  const [text, setText] = useState('正在读取原文…')
  useEffect(() => {
    const controller = new AbortController()
    readPersona(item, controller.signal)
      .then((bytes) => {
        if (!controller.signal.aborted)
          setText(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
      })
      .catch((error) => {
        if (!controller.signal.aborted) setText('原文读取失败，' + error.message)
      })
    return () => controller.abort()
  }, [item])
  return (
    <main className="preview ab-view window-card">
      <a href="#personas">
        <ArrowLeft size={16} />
        返回人格市场
      </a>
      <div className="row">
        <h1>{item.name}</h1>
        <DownloadLink item={item} />
      </div>
      <Gallery item={item} />
      <pre aria-live="polite">{text}</pre>
    </main>
  )
}

export function Card({
  item,
  filter,
}: {
  item: Item
  filter: (term: string) => void
}) {
  const plugin = 'artifact' in item ? item : null
  const script = 'sizeLabel' in item ? item : null
  const persona = 'referenceImages' in item ? item : null
  const tags = plugin
    ? [
        ...(plugin.provides || []).map((id) => 'service:' + id),
        ...plugin.platforms,
        ...(plugin.verified ? ['已审核'] : []),
      ]
    : 'tags' in item
      ? item.tags
      : []
  return (
    <Surface as="article"
      className="card ab-card"
      data-services={plugin?.provides?.length ? plugin.provides.join(' ') + ' ' : undefined}
      data-categories={'categoryKeys' in item ? item.categoryKeys.join(' ') + ' ' : undefined}
      data-script-id={script?.id}
      data-owner={item.login}
      data-id={persona?.id}
      data-search={persona ? undefined : searchText(item)}
      data-persona={persona ? searchText(item) : undefined}
    >
      <div className="info">
        <div className="card-body">
          {persona && (
            <div className="thumbnail persona" aria-hidden="true">
              <Bot size={36} strokeWidth={1.7} />
              {persona.referenceImages[0] && (
                <img
                  src={persona.referenceImages[0]}
                  alt=""
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  onError={(event) => (event.currentTarget.hidden = true)}
                />
              )}
            </div>
          )}
          <div className="copy">
            <div className="byline ab-market-byline">
              <h2>
                {persona ? (
                  <a href={'#personas/' + item.id}>{item.name}</a>
                ) : (
                  (plugin?.displayName ?? item.name)
                )}
              </h2>
              {item.login && (
                <Button variant="plain"
                  className="owner ab-market-author"
                  title={'筛选作者 ' + item.login}
                  aria-label={'筛选作者 ' + item.login}
                  onClick={() => filter('author:' + item.login)}
                >
                  @{item.login}
                </Button>
              )}
            </div>
            <p className="description ab-market-summary">{item.description || '暂无简介'}</p>
          </div>
        </div>
        <div className={'actions ab-market-actions' + (plugin ? ' plugin-actions' : '')}>
          {!plugin && <DownloadLink item={item} />}
          {'version' in item && item.version && (
            <span>
              <Tag size={14} /><bdi>v{item.version}</bdi>
            </span>
          )}
          {persona && <a href={'#personas/' + item.id}>查看原文</a>}
          {item.updatedAt && (
            <time dateTime={item.updatedAt} aria-label={'更新日期 ' + item.updatedAt.slice(0, 10)}>
              {!plugin && '最后更新于 '}{item.updatedAt.slice(0, 10)}
            </time>
          )}
          <a href={item.source} target="_blank" rel="noreferrer noopener">
            <Code2 size={16} />
            源码
          </a>
        </div>
        <details className="access">
          <summary aria-label={(plugin?.displayName ?? item.name) + ' 详情'}>
            详情
            <ChevronDown size={14} />
          </summary>
          <div className="details-body">
            {!plugin && item.updatedAt && (
              <time dateTime={item.updatedAt}>最后更新于 {item.updatedAt.slice(0, 10)}</time>
            )}
            <div className="package">
              {item.login && (
                <img
                  src={'https://avatars.githubusercontent.com/' + item.login + '?s=64'}
                  alt=""
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  onError={(e) => (e.currentTarget.hidden = true)}
                />
              )}
              {item.id}{' '}
              {plugin ? ' · ' + plugin.size : script ? '.js · ' + script.sizeLabel : '.md'}
            </div>
            {plugin && (
              <>
                <p>权限　{plugin.permissions || '无需额外权限'}</p>
                {plugin.dependencies?.length > 0 && (
                  <p className="requirements ab-market-requirements">需先安装{plugin.dependencies.map(dep => (
                    dep.problem ? <span key={dep.id}>{dep.name} · {dep.problem}</span> :
                      <Button variant="plain" type="button" key={dep.id} title={'在插件市场中搜索 ' + dep.id} onClick={() => filter(dep.id)}>
                        {dep.name}
                      </Button>
                  ))}</p>
                )}
                {plugin.requires?.length > 0 && <p>依赖服务　{plugin.requires.join('、')}</p>}
                {plugin.minPluginVersion && <p>最低框架版本　{plugin.minPluginVersion}</p>}
                <div className="plugin-downloads">
                  <DownloadLink item={plugin} />
                  {plugin.artifact.mirror && <a href={plugin.artifact.url}>从原仓库下载 ZIP</a>}
                </div>
              </>
            )}
            <div className="tags">
              {'categoryLabel' in item && <span>{item.categoryLabel}</span>}
              {tags?.map((tag) => (
                <span key={tag}>{tag}</span>
              ))}
            </div>
            {persona && persona.referenceImages.length > 0 && <Gallery item={persona} />}
          </div>
        </details>
      </div>
    </Surface>
  )
}
