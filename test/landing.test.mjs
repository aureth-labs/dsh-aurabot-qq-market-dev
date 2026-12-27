import assert from 'node:assert/strict'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { BrandMark } from '../lib/landing/canvas.js'
import { renderLanding } from '../lib/landing.js'

const generatedAt = '2026-11-30T16:00:00Z'

test('独立市场内联四套 Canvas 配色、明暗选择器和无冲突的插图', () => {
  const html = renderLanding({ index: { generatedAt, entries: [] }, failures: [], renamed: [] })
  const markup = html.slice(html.indexOf('<body>'), html.indexOf('<script id="market-data"'))
  for (const name of ['哦鲸鲸', '阿巴龙', '哈基米', '小克', '浅色', '深色', '跟随系统']) {
    assert.ok(markup.includes(name))
  }
  for (const accent of ['ocean', 'mono', 'ink', 'coffee']) {
    assert.ok(markup.includes('data-palette="' + accent + '"'))
    for (const mode of ['light', 'dark']) {
      assert.ok(html.includes('[data-scheme="default-' + mode + '"][data-accent=' + accent + ']'))
    }
  }
  assert.match(html, /data-accent="ocean" data-mode="dark" data-scheme="default-dark"/)
  assert.match(html, /@keyframes ab-palette-sweep/)
  assert.match(markup, /class="brand"><span class="market-mark"><span class="ab-brand-mark"/)
  assert.doesNotMatch(html, /\.brand svg\s*\{[^}]*fill:/)
  assert.match(markup, /role="radiogroup"/)
  assert.equal(markup.match(/class="ab-canvas-motif"/g)?.length, 1)
  assert.match(markup, /class="ab-edge-light"/)
  const ids = [...markup.matchAll(/\sid="([^"]+)"/g)].map(match => match[1])
  assert.ok(ids.length > 0)
  assert.equal(ids.length, new Set(ids).size)
  for (const [, id] of markup.matchAll(/url\(#([^)]+)\)/g)) assert.ok(ids.includes(id))
})

test('左上角沿用控制台四种图形和对应的深浅颜色', () => {
  const shapes = new Set()
  for (const [icon, light, dark] of [
    ['ocean', '#0964e5', '#74a6ff'], ['mono', '#121213', '#f6f6f6'],
    ['ink', '#09b5b6', '#61e4d8'], ['coffee', '#ce613b', '#f29169'],
  ]) {
    const render = dark => renderToStaticMarkup(createElement(BrandMark, { brand: { icon, dark } }))
    const day = render(false), night = render(true)
    assert.ok(day.includes(light) && night.includes(dark))
    const path = svg => svg.match(/<path[^>]* d="([^"]+)"/)[1]
    assert.equal(path(day), path(night))
    shapes.add(path(day))
  }
  assert.equal(shapes.size, 4)
})

test('市场在首次渲染前恢复配色，嵌入页可跟随文档且允许浏览器禁用存储', () => {
  const html = renderLanding({ index: { generatedAt, entries: [] }, failures: [], renamed: [] })
  const boot = html.match(/<script>([\s\S]+?)<\/script>/)[1]
  function startup(setting, search = '', dark = false, colorScheme = '') {
    const dataset = { accent: 'ocean', mode: 'dark' }
    runInNewContext(boot, {
      parent: {}, frameElement: { style: { colorScheme } }, URLSearchParams, location: { search }, document: { documentElement: { dataset } },
      matchMedia: () => ({ matches: dark }),
      localStorage: { getItem() {
        if (setting === undefined) throw Error('storage denied')
        return setting
      } },
    })
    return [dataset.accent, dataset.scheme, dataset.system !== undefined]
  }
  assert.deepEqual(startup(undefined), ['ocean', 'default-dark', false])
  assert.deepEqual(startup(undefined, '?embed=1'), ['ocean', 'default-light', true])
  assert.deepEqual(startup(null, '?embed=1', false, 'dark'), ['ocean', 'default-dark', true])
  assert.deepEqual(startup('ink/system', '', true), ['ink', 'default-dark', true])
  assert.deepEqual(startup('coffee/light', '?embed=1', true), ['coffee', 'default-light', false])
  assert.deepEqual(startup('mono/light', '?embed=1&host=https://docs.test&theme=coffee/dark'), ['coffee', 'default-dark', false])
  assert.deepEqual(startup('mono/light', '?theme=coffee/dark'), ['mono', 'default-light', false])
  assert.deepEqual(startup('unknown/light'), ['ocean', 'default-dark', false])
})

test('插件市场将清单依赖映射到唯一的插件搜索入口，未收录或多义的链接保留说明', () => {
  const repo = 'https://github.com/author/collection'
  const item = name => ({
    id: 'author/' + name, name, owner: 'author', category: 'tool', kind: 'plugin',
    description: name, version: '1.0.0', capabilities: [], platforms: ['*'],
    source: repo + '/blob/main/data/modules/' + name + '/package.json',
    artifact: { url: 'https://example.org/archive.zip', size: 200 },
  })
  const provider = { ...item('browse'), displayName: '网上冲浪' }
  const consumer = { ...item('feed'), requiredPlugins: [
    provider.source, 'https://raw.githubusercontent.com/author/collection/main/data/modules/browse/package.json',
    repo, 'https://github.com/author/missing',
  ] }
  const html = renderLanding({ index: { generatedAt, entries: [consumer, provider] }, failures: [], renamed: [] })
  const links = html.match(/<p class="requirements ab-market-requirements">([\s\S]*?)<\/p>/)?.[1] ?? ''
  assert.match(links, /在插件市场中搜索 author\/browse">网上冲浪<\/button>/)
  assert.equal(links.match(/<button/g)?.length, 1)
  assert.match(links, /仓库包含多个插件，请指定 package.json/)
  assert.match(links, /市场尚未收录此依赖/)
})

test('the standalone landing page renders cards and reports before JavaScript runs', () => {
  const entry = {
    id: 'alice/demo',
    name: 'demo',
    owner: 'alice',
    kind: 'service',
    provides: ['tts', 'bilibili'],
    category: 'tool',
    displayName: '<em>演示</em>',
    description: '“你好” & {{count}}',
    verified: true,
    version: '1.0.0',
    capabilities: ['chat'],
    platforms: ['*'],
    source: 'https://example.com/package.json',
    artifact: { url: 'https://example.com/demo.zip', size: 2048 },
  }
  const html = renderLanding({
    index: { generatedAt, entries: [entry] },
    failures: [{ reason: 'x < y', source: entry.source }],
    renamed: [{ from: 'a', to: 'b' }],
  })
  assert.doesNotMatch(html, /class="(?:glyph|thumbnail|picture)\b/)
  assert.match(html, /data-services="tts bilibili "/)
  assert.match(html, /<span>service:tts<\/span>/)
  assert.match(html, /<h2>&lt;em&gt;演示/)
  assert.match(html, /“你好” &amp; {{count}}/)
  assert.match(html, /2\.0 KB/)
  const categories = html
    .slice(html.indexOf('<aside'), html.indexOf('</aside>'))
    .replace(/<svg[\s\S]*?<\/svg>/g, '')
  assert.match(
    categories,
    /data-category="tool" aria-pressed="false"><span>工具<\/span><small>1<\/small>/,
  )
  assert.doesNotMatch(categories, /data-category="service"/)
  assert.match(html, /data-categories="tool /)
  assert.match(html, /<span>全平台<\/span>/)
  assert.match(html, /aria-label="筛选作者 alice"/)
  assert.match(html, /x &lt; y/)
  assert.match(html, /<code>a<\/code><\/td><td><code>b<\/code>/)
  assert.match(html, /<style>[\s\S]+?<\/style>/)
  assert.match(html, /<script>[\s\S]+?<\/script>/)
  assert.doesNotMatch(html, /<script[^>]*\bsrc=|<link[^>]*rel="stylesheet"/i)
})

test('三个市场共用作者筛选，支持脚本作者和人格来源仓库，非法用户名不会拼进头像地址', () => {
  const scripts = [
    {
      id: 'demo',
      name: '示例',
      tags: ['互动'],
      author: '@Alice',
      source: 'https://github.com/acme/scripts',
    },
    { id: 'bad', name: '未署名', author: '../foo', source: 'https://example.com/team/demo' },
  ]
  const personas = [
    { id: 'p', name: '小绘', source: 'https://github.com/Bob/cards/blob/main/p.md' },
  ]
  const html = renderLanding({
    index: { generatedAt, entries: [], scripts, personas },
    failures: [],
    renamed: [],
  })
  assert.match(
    html,
    />插件市场<\/a>\s*<a href="#scripts">脚本市场<\/a>\s*<a href="#personas">人格市场/,
  )
  assert.match(html, /data-script-id="demo" data-owner="Alice" data-search="[^"]*互动/)
  assert.match(html, /data-owner="Bob" data-id="p"/)
  const script = html.split('data-script-id="demo"')[1].split('</article>')[0]
  const heading = script.split('class="actions ')[0]
  assert.doesNotMatch(heading, /thumbnail|<svg|<img/)
  assert.match(heading, /<h2>示例<\/h2>/)
  assert.match(html.split('data-id="p"')[1].split('</article>')[0], /class="thumbnail persona"/)
  assert.deepEqual(
    [...html.matchAll(/src="https:\/\/avatars\.githubusercontent\.com\/([^?]+)\?s=64"/g)].map(
      (m) => m[1],
    ),
    ['Alice', 'Bob'],
  )
})

test('an empty registry still renders the clean build report', () => {
  const html = renderLanding({ index: { generatedAt, entries: [] }, failures: [], renamed: [] })
  assert.match(html, /class="report-clean"/)
  assert.doesNotMatch(html, /<article|class="report-block"/)
})

test('人格搜索包含简介和标签，预览图使用图片直链', () => {
  const personas = [
    {
      id: 'whale',
      name: '小鲸鱼',
      description: 'DeepSeek',
      tags: ['群聊'],
      referenceImages: ['https://github.com/test/cards/blob/main/whale.webp'],
    },
  ]
  const html = renderLanding({
    index: { generatedAt, entries: [], personas },
    failures: [],
    renamed: [],
  })
  assert.match(html, /data-persona="whale 小鲸鱼 DeepSeek 群聊 /)
  assert.doesNotMatch(html, /id="persona-tag"/)
  assert.match(
    html.replaceAll('&#x2F;', '/'),
    /<img src="https:\/\/raw\.githubusercontent\.com\/test\/cards\/main\/whale.webp"/,
  )
})

test('索引文字不能结束数据脚本，特殊替换字符和标签能原样还原', () => {
  const name = '</script><script>demo()</script>$&{{app}}<!--app-->'
  const html = renderLanding({
    index: {
      generatedAt,
      entries: [],
      scripts: [{ id: 'demo', name, source: 'https://example.com/demo' }],
    },
    failures: [],
    renamed: [],
  })
  const json = html.match(
    /<script id="market-data" type="application\/json">([\s\S]*?)<\/script>/,
  )[1]
  assert.doesNotMatch(html, /<script>demo/)
  assert.equal(JSON.parse(json).scripts[0].name, name)
})

test('分类按插件去重，服务与分类同名时只统计一次，下载保留原仓库入口', () => {
  const entry = {
    id: 'owner/voice',
    name: 'voice',
    owner: 'owner',
    kind: 'service',
    category: 'service',
    version: '1.2.0',
    updatedAt: generatedAt,
    displayName: '语音',
    platforms: ['*'],
    capabilities: ['network'],
    source: 'https://github.com/owner/test',
    artifact: {
      url: 'https://github.com/owner/test/releases/download/test/file.zip',
      mirror: 'artifacts/file.zip',
      size: 512,
    },
  }
  const html = renderLanding({
    index: { generatedAt, entries: [entry] },
    failures: [],
    renamed: [],
  })
  assert.equal(html.match(/data-category="social"/g)?.length, 1)
  assert.ok(html.includes('<span>互动服务</span><small>1</small>'))
  const [footer, details] = html.split('class="actions ab-market-actions">')[1]
    .split('</details>')[0].split('<details')
  const labels = footer.replaceAll('<!-- -->', '').replace(/<[^>]*>/g, ' ').trim().split(/\s+/)
  assert.deepEqual(labels, ['v1.2.0', '2026-11-30', '源码'])
  assert.ok(footer.includes('href="' + entry.source + '"'))
  assert.doesNotMatch(footer, /download/)
  assert.match(details, /<summary[^>]*>详情/)
  assert.ok(details.includes('href="./artifacts/file.zip" download="voice-1.2.0.zip"'))
  assert.ok(details.includes('href="' + entry.artifact.url + '"'))

  const direct = renderLanding({
    index: { generatedAt, entries: [{ ...entry, artifact: { ...entry.artifact, mirror: undefined } }] },
    failures: [], renamed: [],
  }).split('<details class="access">')[1].split('</details>')[0]
  assert.ok(direct.includes('href="' + entry.artifact.url + '" download="voice-1.2.0.zip"'))
  assert.doesNotMatch(direct, /从原仓库下载 ZIP/)
})

test('脚本和人格沿用插件的单行底栏，下载及原文在详情内', () => {
  const shared = { updatedAt: generatedAt, size: 9876, source: 'https://github.com/owner/repo' }
  const script = { ...shared, id: 'ping', name: '检测', version: '1.2.3', mirror: 'artifacts/ping.js' }
  const persona = { ...shared, id: 'whale', name: '鲸鱼', rawUrl: 'https://example.org/whale.md', characterCount: 1234 }
  const html = renderLanding({
    index: { generatedAt, entries: [], scripts: [script], personas: [persona] },
    failures: [], renamed: [],
  })
  for (const [selector, label, file] of [
    ['data-script-id="ping"', 'v1.2.3', 'ping.js'],
    ['data-id="whale"', '1,234 字', 'whale.md'],
  ]) {
    const card = html.split(selector)[1].split('</article>')[0]
    const [footer, details] = card.split('class="actions ab-market-actions">')[1].split('<details')
    const text = footer.replaceAll('<!-- -->', '').replace(/<[^>]*>/g, ' ').trim().replace(/\s+/g, ' ')
    assert.equal(text, label + ' 2026-11-30 源码')
    assert.ok(footer.includes('href="' + shared.source + '"'))
    assert.doesNotMatch(footer, /download|查看原文/)
    assert.match(details, /<summary[^>]*>详情/)
    assert.doesNotMatch(details, /<time/)
    assert.ok(details.includes('download="' + file + '"'))
    if (file === 'whale.md') assert.match(details, /href="#personas\/whale">查看原文/)
    else assert.match(details, /href="\.\/artifacts\/ping.js"/)
  }
})
