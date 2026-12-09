import { cp } from 'node:fs/promises'

await cp(new URL('../src/landing/', import.meta.url), new URL('../lib/landing/', import.meta.url), {
  recursive: true,
})
