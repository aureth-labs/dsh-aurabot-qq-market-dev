import assert from 'node:assert/strict'
import test from 'node:test'
import { renderLanding } from '../lib/landing.js'

const generatedAt = '2026-11-30T16:00:00Z'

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
  const links = html.match(/<p class="requirements">([\s\S]*?)<\/p>/)?.[1] ?? ''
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
  assert.ok(html.includes('href="./artifacts/file.zip" download="voice-1.2.0.zip"'))
  assert.ok(html.includes('href="' + entry.artifact.url + '"'))
})
