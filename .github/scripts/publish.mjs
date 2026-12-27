import { createHash, randomUUID } from 'node:crypto'
import { appendFileSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const repo = process.env.GITHUB_REPOSITORY
const sha = process.env.GITHUB_SHA
const digest = bytes => createHash('sha256').update(bytes).digest('hex')

async function github(path, method = 'GET', data) {
  const download = method === 'DOWNLOAD'
  const upload = Buffer.isBuffer(data)
  const host = upload ? 'uploads.github.com' : 'api.github.com'
  let res = await fetch('https://' + host + '/repos/' + repo + path, {
    method: download ? 'GET' : method, redirect: download ? 'manual' : 'error', signal: AbortSignal.timeout(120000),
    headers: {
      Accept: download ? 'application/octet-stream' : 'application/vnd.github+json',
      Authorization: 'Bearer ' + process.env.GH_TOKEN,
      'Content-Type': upload ? 'application/octet-stream' : 'application/json',
    },
    body: upload ? data : JSON.stringify(data),
  })
  if (download && res.status === 302) {
    const url = new URL(res.headers.get('location'))
    if (url.protocol !== 'https:') throw Error('附件下载地址无效')
    res = await fetch(url, { signal: AbortSignal.timeout(120000) })
  }
  if (download && res.ok) return Buffer.from(await res.arrayBuffer())
  if (method === 'GET' && res.status === 404) return null
  if (!res.ok) throw Error(method + ' ' + path + ' HTTP ' + res.status + ' ' + (await res.text()).slice(0, 300))
  return res.status === 204 ? null : res.json()
}

async function retry(operation) {
  for (let n = 0; ; n++) {
    try {
      return await operation()
    } catch (error) {
      if (n >= 2) throw error
      await new Promise(resolve => setTimeout(resolve, 500 * 2 ** n))
    }
  }
}

const byTag = tag => '/releases/tags/' + encodeURIComponent(tag)
const releasePath = release => '/releases/' + release.id
const marker = 'Source: ' + sha + '\nRun: ' + process.env.GITHUB_RUN_ID
const record = (tag, status) => {
  console.log(tag, status)
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, '- `' + tag + '` ' + status + '\n')
}

async function download(api, asset) {
  const bytes = await api('/releases/assets/' + asset.id, 'DOWNLOAD')
  if (bytes.length !== asset.size || (asset.digest && asset.digest !== 'sha256:' + digest(bytes)))
    throw Error('下载附件校验失败 ' + asset.name)
  return bytes
}

async function verifyPublished(api, release, files) {
  for (const [name, expected] of files) {
    const asset = release.assets.find(entry => entry.name === name)
    if (!asset || !(await download(api, asset)).equals(expected)) throw Error('发布后下载不一致 ' + name)
  }
}

async function discard(api, draft) {
  try {
    await api(releasePath(draft), 'DELETE')
  } catch {
    console.warn('未能清理草稿', draft.id)
  }
}

async function stage(api, item, body) {
  const draft = await api('/releases', 'POST', {
    draft: true, tag_name: 'staging-' + randomUUID(), target_commitish: sha,
    name: item.title, body, prerelease: !!item.prerelease,
  })
  try {
    for (const [name, bytes] of item.files) {
      const asset = await api(releasePath(draft) + '/assets?name=' + encodeURIComponent(name), 'POST', bytes)
      if (asset.state !== 'uploaded' || asset.name !== name || asset.size !== bytes.length ||
          asset.digest !== 'sha256:' + digest(bytes)) throw Error('附件校验失败 ' + name)
    }
    return draft
  } catch (error) {
    await discard(api, draft)
    throw error
  }
}

async function activate(api, draft, tag) {
  return retry(async () => {
    const published = await api(releasePath(draft), 'PATCH', {
      tag_name: tag, draft: false, target_commitish: sha,
    })
    if (published.tag_name !== tag || published.draft) throw Error('发布结果不符 ' + tag)
    return published
  })
}

async function swap(api, job) {
  const { item, old, draft } = job
  const tag = item.tag
  const previous = []
  for (const asset of old?.assets ?? []) previous.push([asset.name, await retry(() => download(api, asset))])
  const current = await api(byTag(tag))
  if (current?.id !== old?.id) throw Error('发布期间 Release 发生变化 ' + tag)
  // No tag deletion. After a possibly successful DELETE, keep the draft until
  // we can determine what GitHub actually published, even if the response was lost.
  job.started = true
  try {
    if (old) await api(releasePath(old), 'DELETE')
    const published = await activate(api, draft, tag)
    await retry(() => verifyPublished(api, published, item.files))
  } catch (error) {
    const actual = await retry(() => api(byTag(tag)))
    if (actual && actual.id !== draft.id) {
      await discard(api, draft)
      throw error
    }
    if (actual && await verifyPublished(api, actual, item.files).then(() => true, () => false)) return
    if (old) {
      const backup = await stage(api, { title: old.name, prerelease: old.prerelease, files: previous }, old.body)
      if (actual) await api(releasePath(actual), 'DELETE')
      const restored = await activate(api, backup, tag)
      await retry(() => verifyPublished(api, restored, previous))
      if (!actual) await discard(api, draft)
      record(tag, '已恢复原发行包')
    }
    throw error
  }
}

// A rerun of the same Actions run may resume after a lost network response.
// A new push or workflow_dispatch always rebuilds and replaces, even for identical bytes.
export async function publishBatch(items, api = github, { beforeSwap, checkpoint, resume = false } = {}) {
  const jobs = []
  const done = []
  let active
  try {
    for (const item of items) {
      active = item
      const old = await api(byTag(item.tag))
      if (resume && old?.body?.endsWith(marker) &&
          await verifyPublished(api, old, item.files).then(() => true, () => false)) {
        done.push(item)
        record(item.tag, '重跑时已下载核验，无需再次替换')
        continue
      }
      if (old?.immutable) throw Error(item.tag + ' 已启用不可变发行，无法替换')
      const draft = await stage(api, item, item.notes + '\n\n' + marker)
      jobs.push({ item, old, draft, started: false })
      record(item.tag, '草稿已校验 #' + draft.id)
    }
    active = undefined
    await beforeSwap?.()
    for (const job of jobs) {
      active = job.item
      await swap(api, job)
      done.push(job.item)
      record(job.item.tag, '已发布，下载校验通过')
    }
  } catch (error) {
    if (active) record(active.tag, '发布中断，请检查日志并重跑')
    for (const job of jobs) if (!job.started) await discard(api, job.draft)
    throw error
  } finally {
    if (done.length) await checkpoint?.(done, done.length === items.length)
  }
}

export async function replaceRelease(item, api = github) {
  await publishBatch([item], api)
}

export function packages(state, repository, read = readFileSync) {
  const tags = new Set()
  return Object.entries(state).map(([name, { version, artifact }]) => {
    const tag = name.replace(/^@/, '').replace('/', '-') + '-v' + version
    const file = tag + '.zip'
    if (!/^[a-z0-9][\w.+-]*$/i.test(tag) || tags.has(tag) ||
        artifact.url !== 'https://github.com/' + repository + '/releases/download/' + tag + '/' + file)
      throw Error('发行地址或标签异常 ' + tag)
    tags.add(tag)
    const bytes = read('dist/' + file)
    if (bytes.length !== artifact.size || digest(bytes) !== artifact.sha256) throw Error('ZIP 校验失败 ' + tag)
    return { name, tag, title: tag, notes: 'sha256: ' + artifact.sha256, files: [[file, bytes]] }
  })
}

async function main(kind) {
  if (!repo || !sha || !process.env.GH_TOKEN || process.env.GITHUB_REF !== 'refs/heads/main')
    throw Error('仅可从 main 发布')
  if (kind === 'market') {
    const files = ['market.json', 'report.md', 'report.html', 'index.html'].map(name => [name, readFileSync('dist/' + name)])
    return replaceRelease({ tag: 'market-latest', title: '插件市场镜像源',
      notes: '滚动更新 ' + JSON.parse(files[0][1]).generatedAt, files })
  }
  if (kind !== 'plugins') throw Error('未知发布类型')
  const file = '.aurabot/versions.json'
  const state = JSON.parse(readFileSync('dist/' + file))
  const releases = packages(state, repo)
  if (!releases.length) return console.log('没有待发布插件')
  const resume = Number(process.env.GITHUB_RUN_ATTEMPT) > 1
  const message = 'chore: 更新插件发布记录 ' + process.env.GITHUB_RUN_ID + ' [skip ci]'
  const head = (await github('/git/ref/heads/main'))?.object.sha
  if (head !== sha) {
    const diff = resume && head && await github('/compare/' + sha + '...' + head)
    if (!diff || diff.status !== 'ahead' || diff.files?.length !== 1 || diff.files[0].filename !== file ||
        !diff.commits.length || !diff.commits.every(c => c.commit.message === message))
      throw Error('main 已变化，请使用最新提交重新构建')
  }
  const previous = await github('/contents/' + file + '?ref=' + head)
  const original = Buffer.from(previous?.content ?? '', 'base64')
  await publishBatch(releases, github, {
    resume,
    async beforeSwap() {
      if ((await github('/git/ref/heads/main'))?.object.sha !== head) throw Error('准备草稿期间 main 已变化')
    },
    async checkpoint(done, complete) {
      const updated = complete ? state : JSON.parse(original.toString() || '{}')
      for (const { name } of done) updated[name] = state[name]
      const content = Buffer.from(JSON.stringify(updated, null, 2) + '\n')
      if (original.equals(content)) return
      await retry(async () => {
        const latest = await github('/contents/' + file + '?ref=main')
        if (latest && Buffer.from(latest.content, 'base64').equals(content)) return
        if (latest?.sha !== previous?.sha) throw Error('发布记录已变化，拒绝覆盖')
        await github('/contents/' + file, 'PUT', {
          message, branch: 'main', sha: previous?.sha, content: content.toString('base64'),
        })
      })
      record('versions.json', '已同步 ' + done.length + ' 项')
    },
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main(process.argv[2])
