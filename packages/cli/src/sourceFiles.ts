// sourceFiles.ts — shared project source collector + lockfile/map helpers for CLI & MCP.

import { readFile } from 'node:fs/promises'
import { glob } from 'node:fs/promises'
import { join } from 'node:path'
import type {
  CodeSurfaceFile,
  ComponentCodeRef,
  ComponentChangeReport,
  DesignSystemSchema,
  FigmaComponentSnapshot,
} from '@design-spec/compiler'
import { compileAll } from '@design-spec/compiler'

const SOURCE_GLOB = '**/*.{ts,tsx,js,jsx,vue,svelte,dart}'
const IGNORE = /(^|[\\/])(node_modules|dist|build|\.next|\.git|\.design-spec|coverage|playwright-report|test-results)([\\/]|$)/

export const MAP_FILENAME = 'design-spec.map.json'
export const SNAPSHOT_LOCK_PATH = '.design-spec/figma-snapshots.lock.json'

/** Collect all non-generated project source files relative to `root`. */
export async function collectProjectSourceFiles(
  root: string,
  schema?: DesignSystemSchema,
): Promise<CodeSurfaceFile[]> {
  const generated = new Set(
    schema ? compileAll(schema).map((o) => o.filename.replace(/\\/g, '/')) : [],
  )
  const files: CodeSurfaceFile[] = []
  for await (const rel of glob(SOURCE_GLOB, { cwd: root })) {
    const norm = rel.replace(/\\/g, '/')
    if (IGNORE.test(norm) || generated.has(norm)) continue
    try {
      const content = await readFile(join(root, rel), 'utf8')
      files.push({ path: norm, content })
    } catch {
      /* skip unreadable entries */
    }
  }
  return files.sort((a, b) => a.path.localeCompare(b.path))
}

/** Read optional repo-root `design-spec.map.json` explicit component code bindings. */
export async function readExplicitCodeMap(root: string): Promise<Record<string, ComponentCodeRef[]>> {
  try {
    const raw = await readFile(join(root, MAP_FILENAME), 'utf8')
    const parsed = JSON.parse(raw) as Record<string, unknown>
    if (parsed && typeof parsed === 'object' && 'components' in parsed && parsed.components && typeof parsed.components === 'object' && !Array.isArray(parsed.components)) {
      return parsed.components as Record<string, ComponentCodeRef[]>
    }
    return parsed as Record<string, ComponentCodeRef[]>
  } catch {
    return {}
  }
}

export interface SnapshotLockfile {
  version: 1
  updatedAt: string
  snapshots: Record<string, FigmaComponentSnapshot>
  pendingReports?: ComponentChangeReport[]
}

/** Read `.design-spec/figma-snapshots.lock.json` if present. */
export async function readSnapshotLockfile(root: string): Promise<SnapshotLockfile | null> {
  try {
    const raw = await readFile(join(root, SNAPSHOT_LOCK_PATH), 'utf8')
    return JSON.parse(raw) as SnapshotLockfile
  } catch {
    return null
  }
}
