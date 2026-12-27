import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const files = ['registry.jsonl', 'scripts.jsonl', 'personas.jsonl']

function sortKey(line) {
  const entry = /^["{]/.test(line) ? JSON.parse(line) : line
  const url = new URL(typeof entry === 'string' ? entry : entry.url)
  const [account, repo, ...path] = url.pathname.slice(1).split('/').map(decodeURIComponent)
  if (url.hostname === 'github.com' && ['blob', 'raw'].includes(path[0])) path.shift()
  else if (url.hostname !== 'raw.githubusercontent.com') throw Error('需要 GitHub 文件链接')
  if (!account || !repo || !path[0] || path.length < 2 || !path.at(-1)) throw Error('文件路径不完整')

  // path contains the ref followed by the file path. A modules directory may
  // follow a branch with slashes, so read the module name from the file end.
  const filename = path.at(-1)
  const name = filename === 'package.json'
    ? (path.length === 2 ? repo : path.at(-2))
    : filename.replace(/\.(m?js|md)$/i, '')
  const owner = (entry.owner ?? account).toLowerCase()
  const project = name.toLowerCase()
  return [owner[0], project[0], owner, project, url.href.toLowerCase(), line]
}

function compare(a, b) {
  for (let i = 0; i < a.key.length; i++) {
    if (a.key[i] !== b.key[i]) return a.key[i] < b.key[i] ? -1 : 1
  }
  return 0
}

export function sortRegistry(text, file = 'registry') {
  // Only move link lines. Keep comments, empty lines, BOM and line endings in place.
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : ''
  const parts = text.slice(bom.length).split(/(\r?\n)/)
  const positions = []
  const rows = []
  for (let i = 0; i < parts.length; i += 2) {
    const value = parts[i].trim()
    if (!value || value.startsWith('#')) continue
    try {
      positions.push(i)
      rows.push({ line: parts[i], key: sortKey(value) })
    } catch (error) {
      throw Error(file + ':' + (i / 2 + 1) + ' 无法排序，' + error.message)
    }
  }
  rows.sort(compare)
  positions.forEach((index, i) => { parts[index] = rows[i].line })
  return bom + parts.join('')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const changes = files.map(name => {
    const file = 'data/registry/' + name
    const before = readFileSync(file, 'utf8')
    return { file, before, after: sortRegistry(before, file) }
  })
  for (const { file, before, after } of changes) {
    if (after === before) continue
    writeFileSync(file, after)
    console.log('已重新排序 ' + file)
  }
}
