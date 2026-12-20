import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const git = promisify(execFile)

async function pinnedFile(raw: string, refs: Map<string, Promise<string>>) {
  const [, owner, repo, ref, ...path] = new URL(raw).pathname.split('/')
  if (/^[0-9a-f]{40}$/i.test(ref!)) return raw
  const name = decodeURIComponent(ref!)
  if (!/^[\p{L}\p{N}._/-]+$/u.test(name)) throw Error('无效的 Git 引用，请使用文件永久链接')
  const repository = 'https://github.com/' + owner + '/' + repo + '.git'
  const key = repository + '#' + name
  if (!refs.has(key)) {
    const branch = 'refs/heads/' + name
    const tag = 'refs/tags/' + name
    const resolve = git(
      'git',
      [
        '-c',
        'credential.helper=',
        'ls-remote',
        '--exit-code',
        '--',
        repository,
        branch,
        tag,
        tag + '^{}',
      ],
      { timeout: 15000, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } },
    ).then(({ stdout }) => {
      const hashes = new Map(
        stdout
          .trim()
          .split(/\r?\n/)
          .map((line) => {
            const [sha, reference] = line.split('\t')
            return [reference, sha] as const
          }),
      )
      const sha = hashes.get(branch) || hashes.get(tag + '^{}') || hashes.get(tag)
      if (!sha || !/^[a-f0-9]{40}$/.test(sha)) throw Error('无法解析 Git 提交')
      return sha
    })
    refs.set(key, resolve)
  }
  return (
    'https://raw.githubusercontent.com/' + [owner, repo, await refs.get(key), ...path].join('/')
  )
}

// 同一轮只解析一次分支；每个文件每轮都重新下载，不依赖可选的脚本版本。
export function createFileReader() {
  const refs = new Map<string, Promise<string>>()
  return async (raw: string, kind: '脚本' | '人格') => {
    const rawUrl = await pinnedFile(raw, refs)
    const response = await fetch(rawUrl, {
      headers: { 'cache-control': 'no-cache' },
      signal: AbortSignal.timeout(15_000),
      redirect: 'error',
    })
    if (!response.ok || !response.body) throw Error('GitHub 文件读取失败，HTTP ' + response.status)
    const chunks: Uint8Array[] = []
    let size = 0
    for await (const chunk of response.body) {
      size += chunk.byteLength
      if (size > 256 * 1024) throw Error(kind + '文件超过 256 KiB')
      chunks.push(chunk)
    }
    return { rawUrl, bytes: Buffer.concat(chunks), size }
  }
}
