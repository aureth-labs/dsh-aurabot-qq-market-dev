import { setTimeout as wait } from 'node:timers/promises'

export class TemporaryFailure extends Error {}

// Each attempt creates a fresh timeout and restarts a partially read response.
export async function retryRead<T>(read: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await read()
    } catch (error) {
      const transient = error instanceof TemporaryFailure ||
        (error instanceof TypeError && /fetch failed|terminated|network/i.test(error.message)) ||
        (error instanceof Error && ['AbortError', 'TimeoutError'].includes(error.name)) ||
        /^(ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ECONNREFUSED)$/.test(String((error as NodeJS.ErrnoException)?.code))
      if (!transient) throw error
      if (attempt === 2) throw new TemporaryFailure((error as Error).message, { cause: error })
      await wait(250 * 2 ** attempt)
    }
  }
}

export function checkResponse(res: Response, label: string) {
  if (res.ok && res.body) return
  const message = label + ' HTTP ' + res.status
  if (res.status === 408 || res.status === 429 || res.status >= 500) throw new TemporaryFailure(message)
  throw Error(message)
}

export function transientFlag(error: unknown) {
  return error instanceof TemporaryFailure ? { transient: true } : {}
}
