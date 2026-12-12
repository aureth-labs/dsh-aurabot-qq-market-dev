import assert from 'node:assert/strict'
import test from 'node:test'
import { renderLanding } from '../lib/landing.js'

const generatedAt = '2026-11-30T16:00:00Z'

test('the standalone landing page renders cards and reports before JavaScript runs', () => {
  const entry = {
    id: 'alice/demo',
    name: 'demo',
    owner: 'alice',
    category: 'tool',
    displayName: '<em>演示</em>',
    description: '“你好” & {{count}}',
    verified: true,
    version: '1.0.0',
    capabilities: ['chat'],
    platforms: ['qq'],
    source: 'https://example.com/package.json',
    artifact: { url: 'https://example.com/demo.zip', size: 2048 },
  }
  const html = renderLanding({
    index: { generatedAt, entries: [entry] },
    failures: [{ reason: 'x < y', source: entry.source }],
    renamed: [{ from: 'a', to: 'b' }],
  })
  assert.match(html, /<h2>&lt;em&gt;演示/)
  assert.match(html, /“你好” &amp; {{count}}/)
  assert.match(html, /2\.0 KB/)
  assert.match(html, /x &lt; y/)
  assert.match(html, /<code>a<\/code><\/td><td><code>b<\/code>/)
  assert.match(html, /<style>[\s\S]+?<\/style>/)
  assert.match(html, /<script>[\s\S]+?<\/script>/)
  assert.doesNotMatch(html, /<script[^>]*\bsrc=|<link[^>]*rel="stylesheet"/i)
})

test('an empty registry still renders the clean build report', () => {
  const html = renderLanding({ index: { generatedAt, entries: [] }, failures: [], renamed: [] })
  assert.match(html, /class="report-clean"/)
  assert.doesNotMatch(html, /<article|class="report-block"/)
})

test('人格搜索包含简介和标签，预览图使用图片直链', () => {
  const personas = [{
    id: 'whale', name: '小鲸鱼', description: 'DeepSeek', tags: ['群聊'],
    referenceImages: ['https://github.com/test/cards/blob/main/whale.webp'],
  }]
  const html = renderLanding({ index: { generatedAt, entries: [], personas }, failures: [], renamed: [] })
  assert.match(html, /data-persona="whale 小鲸鱼 DeepSeek 群聊 /)
  assert.doesNotMatch(html, /id="persona-tag"/)
  assert.match(html.replaceAll('&#x2F;', '/'), /<img src="https:\/\/raw\.githubusercontent\.com\/test\/cards\/main\/whale.webp"/)
})
