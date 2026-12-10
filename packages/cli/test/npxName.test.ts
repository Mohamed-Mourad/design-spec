// Guard against accidental references to the unrelated third-party unscoped
// `design-spec` npm package. Our CLI is `@design-spec/cli`.

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(__dirname, '../../..')
const ROOTS = ['README.md', 'packages/cli/src', 'packages/cli/README.md', 'packages/compiler/README.md']
const TEXT = /\.(ts|md|js)$/
const SELF = relative(ROOT, __filename).split(sep).join('/')

const BAD = [/npx design-spec(?![\w/-])/, /(?<![@\w/-])design-spec@latest/]

function walk(path: string): string[] {
  const stat = statSync(path)
  if (stat.isFile()) return TEXT.test(path) ? [path] : []
  return readdirSync(path)
    .filter((name) => name !== 'node_modules' && name !== 'dist')
    .flatMap((name) => walk(join(path, name)))
}

describe('npx package name guard', () => {
  it('never tells anyone to run the unscoped design-spec package', () => {
    const hits: string[] = []
    for (const file of ROOTS.flatMap((r) => walk(join(ROOT, r)))) {
      const rel = relative(ROOT, file).split(sep).join('/')
      if (rel === SELF) continue
      readFileSync(file, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (BAD.some((re) => re.test(line))) hits.push(`${rel}:${i + 1}: ${line.trim()}`)
        })
    }
    expect(hits).toEqual([])
  })
})
