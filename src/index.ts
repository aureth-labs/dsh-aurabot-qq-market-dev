#!/usr/bin/env node
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { mirrorArtifacts } from './artifacts.js'
import { buildMarket, readPreviousIndex, stampMarketFiles } from './build.js'
import { parseRegistry } from './registry.js'
import { renderLanding } from './landing.js'
import { createFileReader } from './github-file.js'
import { buildPersonas } from './personas.js'
import { buildScripts } from './scripts.js'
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
    console.error(
      '用法：node lib/index.js build [--registry data/registry/registry.jsonl] [--out dist/market.json] [--previous previous/market.json] [--report dist/report.md] [--verified data/verified.json] [--artifact-dir dist-of-author] [--strict]',
    )
    return 2
  }

  const registry = arg('--registry', 'data/registry/registry.jsonl')
  const registryPath = resolve(registry)
  const outPath = resolve(arg('--out', 'dist/market.json'))
  const reportPath = resolve(arg('--report', 'dist/report.md'))
  const verifiedPath = resolve(arg('--verified', 'data/verified.json'))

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
    Array.isArray(verifiedRaw)
      ? verifiedRaw.filter((id): id is string => typeof id === 'string')
      : [],
  )

  const previousPath = resolve(arg('--previous', outPath))
  const prior = await readPreviousIndex(previousPath)
  const previous = prior.entries
  const result = await buildMarket(sources, { verified, previous })
  for (const reason of errors) result.failures.push({ source: registry, reason })

  const reused = await mirrorArtifacts(
    result,
    dirname(outPath),
    arg('--artifact-dir', '') || undefined,
    {
      entries: previous,
      root: dirname(previousPath),
    },
  )
  console.log(`复用已校验的同版本插件 ZIP：${reused} 个`)
  const readSource = createFileReader()
  result.index.personas = await buildPersonas(
    resolve(arg('--personas', 'data/registry/personas.jsonl')),
    result.failures,
    readSource,
  )
  result.index.scripts = await buildScripts(
    resolve(arg('--scripts', 'data/registry/scripts.jsonl')),
    dirname(outPath),
    result.failures,
    readSource,
  )

  stampMarketFiles(result.index, prior)
  await mkdir(dirname(outPath), { recursive: true })
  await writeFile(outPath, JSON.stringify(result.index, null, 2) + '\n')
  await mkdir(dirname(reportPath), { recursive: true })
  await writeFile(reportPath, renderReport(result))

  const landingPath = resolve(dirname(outPath), 'index.html')
  await writeFile(landingPath, renderLanding(result), 'utf8')

  console.log(
    `收录 ${result.index.entries.length} 个，跳过 ${result.failures.length} 个，重命名 ${result.renamed.length} 个（人格 ${result.index.personas.length} 个，脚本 ${result.index.scripts.length} 个）`,
  )
  console.log(`索引：${outPath}`)
  console.log(`报告：${reportPath}`)
  console.log(`落地页：${landingPath}`)

  if (result.failures.length && flag('--strict')) return 1
  return 0
}

process.exitCode = await main()
