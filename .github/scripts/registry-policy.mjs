const targets = new Map([
  ['data/registry/registry.jsonl', /\/package\.json$/],
  ['data/registry/scripts.jsonl', /\/[^/]+\.m?js$/i],
  ['data/registry/personas.jsonl', /\/[^/]+\.md$/i],
])

function ownEntry(line, login, suffix) {
  if (!/^"https:\/\/github\.com\/[^"\\\s?#\x00-\x1f]+"$/.test(line)) return false
  const [owner, repo, mode, ref, ...path] = line.slice('"https://github.com/'.length, -1).split('/')
  if (owner.toLowerCase() !== login.toLowerCase() || !/^[\w.-]+$/.test(repo ?? '') ||
      mode !== 'blob' || !ref || !path.length || !suffix.test('/' + path.join('/'))) return false
  try {
    return [repo, ref, ...path].every(part => {
      const name = decodeURIComponent(part)
      return name && name !== '.' && name !== '..' && !/[\\/%?#\x00-\x1f]/.test(name)
    })
  } catch {
    return false
  }
}

export function candidate(pr) {
  const { additions: a, deletions: d } = pr
  return pr.state === 'open' && pr.draft === false && pr.base.ref === 'main' &&
    pr.user?.type === 'User' && /^[a-z\d][a-z\d-]{0,38}$/i.test(pr.user.login) &&
    Number.isInteger(a) && Number.isInteger(d) &&
    ((d === 0 && a > 0) || (a === 0 && d > 0)) && a + d <= 10 &&
    pr.changed_files > 0 && pr.changed_files <= targets.size
}

export function submission(pr, files) {
  if (!candidate(pr) || files.length !== pr.changed_files) return
  const changes = new Map()
  const unique = new Set()
  for (const file of files) {
    const suffix = targets.get(file.filename)
    if (!suffix || changes.has(file.filename) || file.status !== 'modified' || !file.patch?.startsWith('@@ ')) return
    const lines = file.patch.split('\n').filter(line => /^[+-]/.test(line))
    if (!lines.length || file.additions !== (pr.additions ? lines.length : 0) ||
        file.deletions !== (pr.deletions ? lines.length : 0)) return
    const entries = []
    for (const line of lines) {
      const value = line.slice(1)
      if (line[0] !== (pr.additions ? '+' : '-') || !ownEntry(value, pr.user.login, suffix) || unique.has(value)) return
      unique.add(value)
      entries.push(value)
    }
    changes.set(file.filename, entries)
  }
  if (unique.size === pr.additions + pr.deletions) return changes
}

export function eligible(pr, files) {
  return !!submission(pr, files)
}

export function appendOnly(original, current, proposed, additions) {
  if (![original, current, proposed].every(text => text.endsWith('\n'))) return
  const added = new Set(additions)
  const before = original.slice(0, -1).split('\n')
  const rows = proposed.slice(0, -1).split('\n')
  // The PR may insert links anywhere but must leave all existing lines untouched.
  if (added.size !== additions.length || rows.length !== before.length + added.size) return
  let index = 0
  for (const row of rows) {
    if (!added.delete(row) && before[index++] !== row) return
  }
  if (added.size || index !== before.length) return

  // A previous Actions run may have sorted main while this PR was open.
  // All original rows must still exist, including duplicates.
  const counts = new Map()
  for (const row of current.slice(0, -1).split('\n')) counts.set(row, (counts.get(row) ?? 0) + 1)
  if (additions.some(line => counts.has(line))) return
  for (const row of before) {
    if (!counts.get(row)) return
    counts.set(row, counts.get(row) - 1)
  }
  return current + additions.join('\n') + '\n'
}
