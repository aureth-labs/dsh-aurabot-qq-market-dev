import { readFileSync, readdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import test from 'node:test'

const dir = new URL('../data/registry/', import.meta.url)
for (const name of readdirSync(dir).filter((file) => file.endsWith('.jsonl'))) {
  test(name + ' 每行是一个带双引号的链接', () => {
    const lines = readFileSync(new URL(name, dir), 'utf8')
      .replace(/\r?\n$/, '')
      .split(/\r?\n/)
    for (const [i, line] of lines.entries()) {
      const label = name + ':' + (i + 1)
      assert.match(line, /^"https:\/\/github\.com\/[^"\s]+"$/, label)
      assert.equal(JSON.stringify(JSON.parse(line)), line, label)
    }
  })
}
