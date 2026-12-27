import { checkResponse, retryRead, TemporaryFailure } from './network.js'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const git = promisify(execFile)

export async function pinnedFile(raw: string, refs: Map<string, Promise<string>>) {
  const [, owner, repo, ref, ...path] = new URL(raw).pathname.split('/')
  if (/^[0-9a-f]{40}$/i.test(ref!)) return raw
  const name = decodeURIComponent(ref!)
  if (!/^[\p{L}\p{N}._/-]+$/u.test(name)) throw Error('无效的 Git 引用，请使用文件永久链接')
  const repository = 'https://github.com/' + owner + '/' + repo + '.git'
  const key = repository + '#' + name
  if (!refs.has(key)) {
    const branch = 'refs/heads/' + name
    const tag = 'refs/tags/' + name
    const resolve = retryRead(() => git(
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
    ).catch(error => {
      if (error.killed || /timed out|connection reset|could not resolve|error: (429|5\d\d)/i.test(error.stderr || ''))
        throw new TemporaryFailure('暂时无法读取 Git 分支')
      throw Error('无法读取 Git 分支，请确认仓库和分支公开可用')
    })).then(({ stdout }) => {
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

export function createFileReader() {
  const refs = new Map<string, Promise<string>>()
  return async (raw: string, kind: '脚本' | '人格') => {
    const rawUrl = await pinnedFile(raw, refs)
    return retryRead(async () => {
      const response = await fetch(rawUrl, {
        headers: { 'cache-control': 'no-cache' },
        signal: AbortSignal.timeout(15_000),
        redirect: 'error',
      })
      checkResponse(response, 'GitHub 文件读取失败')
      const chunks: Uint8Array[] = []
      let size = 0
      for await (const chunk of response.body!) {
        size += chunk.byteLength
        if (size > 256 * 1024) throw Error(kind + '文件超过 256 KiB')
        chunks.push(chunk)
      }
      return { rawUrl, bytes: Buffer.concat(chunks), size }
    })
  }
}
