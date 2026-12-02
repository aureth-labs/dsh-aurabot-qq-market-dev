import { existsSync } from 'node:fs'
import { readFile, readdir } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'
import Ajv2020 from 'ajv/dist/2020.js'
import addFormats from 'ajv-formats'
import { buildMarket } from '../lib/build.js'

const readJson = async path => JSON.parse(await readFile(path, 'utf8'))
const schema = name => readJson(new URL('../schemas/' + name + '.schema.json', import.meta.url))
const ajv = new Ajv2020({ allErrors: true })
addFormats(ajv)
const packageSchema = await schema('package')
const checkPackage = ajv.compile(packageSchema)
const checkMarket = ajv.compile(await schema('market'))
// 新版本打包前还没有 ZIP，因此只有 artifact 可以暂缺。已填写的字段仍完整校验。
const authorSchema = structuredClone(packageSchema)
delete authorSchema.$id
authorSchema.$defs.aurabot.required = authorSchema.$defs.aurabot.required.filter(key => key !== 'artifact')
const checkSourcePackage = ajv.compile(authorSchema)

function diagnostic(file, message) {
  console.error(`${file}: ${message}`)
  if (process.env.GITHUB_ACTIONS === 'true') {
    const escape = value => value.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')
    const property = escape(file).replaceAll(',', '%2C').replaceAll(':', '%3A')
    console.log(`::error file=${property}::${escape(message)}`)
  }
  process.exitCode = 1
}

function describe(error) {
  const field = error.params.missingProperty ?? error.params.additionalProperty
  const path = field ? error.instancePath + '/' + field : error.instancePath
  const choices = error.params.allowedValues
  return `${path || '/'} ${error.message}${choices ? ' (' + choices.join(', ') + ')' : ''}`
}

async function main() {
  const packed = process.argv[2] === '--packed'
  const owner = (process.env.GITHUB_REPOSITORY_OWNER || process.env.GITHUB_REPOSITORY?.split('/')[0] || process.env.AURABOT_PREVIEW_OWNER)?.toLowerCase()
  if (!owner) throw Error('请设置 GITHUB_REPOSITORY_OWNER 或 AURABOT_PREVIEW_OWNER')
  const statePath = '.aurabot/versions.json'
  const versions = !packed && existsSync(statePath) ? await readJson(statePath) : {}
  const files = packed ? process.argv.slice(3) : (await readdir('modules', { withFileTypes: true }))
    .filter(entry => entry.isDirectory() && !entry.name.startsWith('.'))
    .map(entry => join('modules', entry.name, 'package.json')).filter(file => existsSync(file))
  if (packed && !files.length) throw Error('--packed 需要待发布的清单路径')

  const sources = []
  for (const file of files) {
    let pkg
    try {
      pkg = await readJson(file)
    } catch (error) {
      diagnostic(file, error.message)
      continue
    }
    const alreadyPublished = Object.hasOwn(versions, pkg?.name) && versions[pkg.name] === pkg.version
    const check = packed || alreadyPublished ? checkPackage : checkSourcePackage
    if (!check(pkg)) {
      for (const error of check.errors) diagnostic(file, 'package.schema.json ' + describe(error))
      continue
    }
    if (pkg.aurabot.artifact) sources.push({ url: resolve(file), owner })
  }

  // 复用市场生成条目的逻辑，包括 scope、依赖和平台检查。
  const { index, failures } = await buildMarket(sources)
  const displayPath = path => relative(process.cwd(), path).split(sep).join('/')
  for (const failure of failures) diagnostic(displayPath(failure.source), failure.reason)
  if (!checkMarket(index)) {
    for (const error of checkMarket.errors) {
      const row = /^\/entries\/(\d+)/.exec(error.instancePath)
      const file = row ? displayPath(index.entries[Number(row[1])].source) : 'market.json'
      diagnostic(file, 'market.schema.json ' + describe(error))
    }
  }
  if (!process.exitCode) console.log(`已校验 ${files.length} 个${packed ? '待发布' : '插件'}清单。`)
}

await main()
