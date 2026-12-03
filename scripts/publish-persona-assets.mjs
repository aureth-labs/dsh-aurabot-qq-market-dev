import { execFileSync } from 'node:child_process'
import { copyFile, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildPersonas } from '../lib/personas.js'

const repo = process.env.GITHUB_REPOSITORY
const tag = 'market-latest'
const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
const tmp = await mkdtemp(join(tmpdir(), 'persona-assets-'))
const cards = await buildPersonas('personas', tmp)
let release
try {
  release = JSON.parse(gh('api', `repos/${repo}/releases/tags/${tag}`))
} catch (error) {
  if (!String(error.stderr).includes('HTTP 404')) throw error
  gh('release', 'create', tag, '--title', '插件市场镜像源', '--notes', '市场索引与下载附件')
  release = JSON.parse(gh('api', `repos/${repo}/releases/tags/${tag}`))
}
const listAssets = () => JSON.parse(gh('api', '--paginate', '--slurp', `repos/${repo}/releases/${release.id}/assets?per_page=100`)).flat()
const assets = listAssets()
const published = new Map(assets.map(asset => [asset.name, asset]))
const stats = new Map()
for (const asset of assets) {
  const match = /^persona-([a-z0-9_-]+)\.([0-9a-f]{64})\.md$/.exec(asset.name)
  if (match) stats.set(match[1], (stats.get(match[1]) || 0) + asset.download_count)
}
const snapshot = []
for (const card of cards) {
  const filename = `persona-${card.id}.${card.sha256}.md`
  const asset = published.get(filename)
  if (!asset) {
    const file = join(tmp, filename)
    await copyFile(join(tmp, 'artifacts', card.sha256 + '.md'), file)
    gh('release', 'upload', tag, file + '#' + card.id + '.md')
  } else if (asset.digest !== 'sha256:' + card.sha256 || asset.size !== card.size) {
    throw Error('已发布的人格文件校验失败：' + filename)
  }
  snapshot.push({ id: card.id, sha256: card.sha256, downloads: stats.get(card.id) || 0,
    downloadUrl: `https://github.com/${repo}/releases/download/${tag}/${filename}` })
}
await writeFile(process.argv[2], JSON.stringify(snapshot))
