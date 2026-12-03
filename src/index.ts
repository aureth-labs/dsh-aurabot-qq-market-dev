#!/usr/bin/env node
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { mirrorArtifacts } from './artifacts.js'
import { buildMarket } from './build.js'
import { parseRegistry } from './registry.js'
import { renderLanding } from './landing.js'
import { buildPersonas } from './personas.js'
import { renderReport } from './report.js'

const arg = (name: string, fallback: string): string => {
  const i = process.argv.indexOf(name)
  const value = i > 0 ? process.argv[i + 1] : undefined
  return value ?? fallback
}

const flag = (name: string): boolean => process.argv.includes(name)

async function readJsonIfExists(path: string): Promise<unknown | null> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as unknown
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

async function main(): Promise<number> {
  const command = process.argv[2]
  if (command !== 'build') {
    console.error('用法：node lib/index.js build [--registry registry.jsonl] [--out dist/market.json] [--report dist/report.md] [--verified verified.json] [--artifact-dir dist-of-author] [--strict]')
    return 2
  }

  const registry = arg('--registry', 'registry.jsonl')
  const registryPath = resolve(registry)
  const outPath = resolve(arg('--out', 'dist/market.json'))
  const reportPath = resolve(arg('--report', 'dist/report.md'))
  const verifiedPath = resolve(arg('--verified', 'verified.json'))

  let registryText: string
  try {
    registryText = await readFile(registryPath, 'utf8')
  } catch {
    console.error(`${registryPath} 读不出来`)
    return 2
  }
  const { sources, errors } = parseRegistry(registryText)
  if (!sources.length) console.warn(`! 收录表是空的（一行一个 GitHub 文件链接）`)

  const verifiedRaw = (await readJsonIfExists(verifiedPath)) as unknown
  const verified = new Set<string>(
    Array.isArray(verifiedRaw) ? verifiedRaw.filter((id): id is string => typeof id === 'string') : [],
  )

  const result = await buildMarket(sources, { verified })
  for (const reason of errors) result.failures.push({ source: registry, reason })

  await mirrorArtifacts(result,dirname(outPath),arg('--artifact-dir','') || undefined)
  const personas = await buildPersonas(resolve('personas'), dirname(outPath))
  const snapshot = arg('--persona-downloads', '')
  if (snapshot) {
    const stats = JSON.parse(await readFile(snapshot, 'utf8')) as { id: string; sha256: string; downloadUrl: string; downloads: number }[]
    for (const card of personas) {
      const stat = stats.find(row => row.id === card.id && row.sha256 === card.sha256)
      if (!stat || !Number.isSafeInteger(stat.downloads) || stat.downloads < 0) throw Error('缺少人格下载记录：' + card.id)
      card.downloadUrl = stat.downloadUrl
      card.downloads = stat.downloads
    }
  }
  result.index.personas = personas.map(({ raw, ...card }) => card)

  await mkdir(dirname(outPath), { recursive: true })
  await writeFile(outPath, JSON.stringify(result.index, null, 2) + '\n')
  await mkdir(dirname(reportPath), { recursive: true })
  await writeFile(reportPath, renderReport(result))

  // Pages 的根路径得有东西，否则 / 直接 404，看着像没部署成功。
  const landingPath = resolve(dirname(outPath), 'index.html')
  await writeFile(landingPath, renderLanding(result, personas), 'utf8')

  console.log(`收录 ${result.index.entries.length} 个，跳过 ${result.failures.length} 个，重命名 ${result.renamed.length} 个`)
  console.log(`索引：${outPath}`)
  console.log(`报告：${reportPath}`)
  console.log(`落地页：${landingPath}`)

  // 作者本地验包时可以要求每条记录都通过。
  if (result.failures.length && flag('--strict')) return 1
  return 0
}

process.exitCode = await main()
