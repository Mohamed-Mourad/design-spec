// icons/scan.ts — pure, static, zero-I/O icon usage scanner across React, Vue, and Flutter.
//
// Reads already-loaded `{ path, content }` source files and emits a deterministic
// IconInventory: unique icons, libraries, counts, exact file:line locations, and
// consistency issues (mixed libraries, inline SVGs, off-scale sizes, stroke drift).

import type { DesignSystemSchema } from '../types/schema.js'
import { dimensionToPx } from '../nestedRadius.js'
import type {
  IconConsistencyIssue,
  IconInventory,
  IconInventoryEntry,
  IconLibrary,
  IconSourceFile,
  IconUsage,
} from './types.js'

interface PackageMatcher {
  library: IconLibrary
  test: (pkg: string) => boolean
}

const PACKAGE_MATCHERS: PackageMatcher[] = [
  {
    library: 'lucide',
    test: (pkg) => pkg === 'lucide-react' || pkg === '@lucide/vue' || pkg === 'lucide-vue-next' || pkg === 'lucide-svelte' || pkg === 'lucide-solid',
  },
  {
    library: 'heroicons',
    test: (pkg) => pkg.startsWith('@heroicons/'),
  },
  {
    library: 'tabler',
    test: (pkg) => pkg.startsWith('@tabler/icons-'),
  },
  {
    library: 'react-icons',
    test: (pkg) => pkg === 'react-icons' || pkg.startsWith('react-icons/'),
  },
  {
    library: 'material',
    test: (pkg) => pkg === '@mui/icons-material' || pkg.startsWith('@mui/icons-material/'),
  },
]

export function classifyIconPackage(pkg: string): IconLibrary | null {
  for (const m of PACKAGE_MATCHERS) {
    if (m.test(pkg)) return m.library
  }
  return null
}

/** Normalize an icon symbol name to a comparable kebab-case glyph key. */
export function canonicalIconName(raw: string): string {
  return raw
    .replace(/Icon$/, '')
    .replace(/^Icon(?=[A-Z])/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[_\s]+/g, '-')
    .toLowerCase()
}

function lineColAt(content: string, offset: number): { line: number; column: number } {
  let line = 1
  let lastNl = -1
  for (let i = 0; i < offset; i++) {
    if (content.charCodeAt(i) === 10) {
      line++
      lastNl = i
    }
  }
  return { line, column: offset - lastNl }
}

interface ImportedIcon {
  rawName: string
  localName: string
  library: IconLibrary
  importPackage: string
  importLine: number
  importColumn: number
}

const NAMED_IMPORT_RE = /import\s+(?!type\b)\{([\s\S]*?)\}\s+from\s+['"]([^'"]+)['"]/g

function extractNamedImports(content: string): ImportedIcon[] {
  const out: ImportedIcon[] = []
  NAMED_IMPORT_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = NAMED_IMPORT_RE.exec(content)) !== null) {
    const body = match[1]
    const pkg = match[2]
    const library = classifyIconPackage(pkg)
    if (!library) continue

    const pos = lineColAt(content, match.index)
    for (const part of body.split(',')) {
      const cleaned = part.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*/g, '').trim()
      if (!cleaned || cleaned.startsWith('type ')) continue
      const aliasMatch = /^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/.exec(cleaned)
      const rawName = aliasMatch ? aliasMatch[1] : cleaned
      const localName = aliasMatch ? aliasMatch[2] : cleaned
      // Skip non-icon helper exports (e.g. `createLucideIcon`, `type LucideProps`)
      if (!/^[A-Z]/.test(rawName)) continue
      out.push({
        rawName,
        localName,
        library,
        importPackage: pkg,
        importLine: pos.line,
        importColumn: pos.column,
      })
    }
  }
  return out
}

function extractAttr(attrs: string, names: string[]): string | undefined {
  for (const name of names) {
    // Matches JSX `size={16}`, Vue `:size="16"`, HTML `size="16"`, `stroke-width="2"`
    const re = new RegExp(`(?::)?${name}\\s*=\\s*(?:\\{\\s*['"]?([^}'"]+)['"]?\\s*\\}|['"]([^'"]+)['"])`)
    const m = re.exec(attrs)
    const val = (m?.[1] ?? m?.[2])?.trim()
    if (val) return val
  }
  return undefined
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function scanWebFile(file: IconSourceFile): IconUsage[] {
  const usages: IconUsage[] = []
  const imports = extractNamedImports(file.content)

  for (const imp of imports) {
    // 1. Direct JSX/Vue tag usages: <ArrowRight size={16} />
    const tagRe = new RegExp(`<${escapeRegExp(imp.localName)}(?=[\\s/>])([^>]*)>`, 'g')
    let foundUsage = false
    let m: RegExpExecArray | null
    while ((m = tagRe.exec(file.content)) !== null) {
      foundUsage = true
      const attrs = m[1] ?? ''
      const { line, column } = lineColAt(file.content, m.index)
      usages.push({
        file: file.path,
        line,
        column,
        rawName: imp.rawName,
        importedAs: imp.localName,
        library: imp.library,
        importPackage: imp.importPackage,
        size: extractAttr(attrs, ['size', 'width', 'height']),
        strokeWidth: extractAttr(attrs, ['strokeWidth', 'stroke-width']),
      })
    }

    // 2. Dynamic / data-driven references (e.g. `{ icon: ArrowRight }`, `:is="ArrowRight"`):
    // count as one usage at the import site when no literal JSX/template tag was matched.
    if (!foundUsage) {
      usages.push({
        file: file.path,
        line: imp.importLine,
        column: imp.importColumn,
        rawName: imp.rawName,
        importedAs: imp.localName,
        library: imp.library,
        importPackage: imp.importPackage,
      })
    }
  }

  // 3. Inline raw <svg ...> elements (potential drift / custom icon candidates)
  const svgRe = /<svg(?:\s([^>]*))?>/g
  let sm: RegExpExecArray | null
  while ((sm = svgRe.exec(file.content)) !== null) {
    const attrs = sm[1] ?? ''
    const { line, column } = lineColAt(file.content, sm.index)
    const label = extractAttr(attrs, ['aria-label', 'data-icon', 'id'])
    usages.push({
      file: file.path,
      line,
      column,
      rawName: label ? `svg:${label}` : 'inline-svg',
      importedAs: 'svg',
      library: 'custom-svg',
      size: extractAttr(attrs, ['width', 'height']),
      strokeWidth: extractAttr(attrs, ['strokeWidth', 'stroke-width']),
    })
  }

  return usages
}

function scanDartFile(file: IconSourceFile): IconUsage[] {
  const usages: IconUsage[] = []
  const re = /\bIcons\.([a-z][a-z0-9_]*)\b/g
  let m: RegExpExecArray | null
  while ((m = re.exec(file.content)) !== null) {
    const name = m[1]
    const { line, column } = lineColAt(file.content, m.index)
    // Look ahead slightly inside `Icon(Icons.foo, size: 20)` for a size argument
    const window = file.content.slice(m.index, m.index + 80)
    const sizeMatch = /\bsize\s*:\s*([0-9]+(?:\.[0-9]+)?)/.exec(window)
    usages.push({
      file: file.path,
      line,
      column,
      rawName: name,
      importedAs: `Icons.${name}`,
      library: 'flutter-material',
      importPackage: 'package:flutter/material.dart',
      size: sizeMatch?.[1],
    })
  }
  return usages
}

function isDartPath(path: string): boolean {
  return path.endsWith('.dart')
}

function isScannablePath(path: string): boolean {
  return /\.(tsx|jsx|ts|js|mjs|vue|svelte|dart)$/.test(path)
}

function nearestIconSizeToken(px: number, schema?: DesignSystemSchema): string | undefined {
  if (!schema) return undefined
  let best: { key: string; diff: number } | null = null
  for (const [k, raw] of Object.entries(schema.icons.size)) {
    const target = dimensionToPx(raw)
    if (target === null) continue
    const diff = Math.abs(target - px)
    if (best === null || diff < best.diff || (diff === best.diff && k < best.key)) {
      best = { key: k, diff }
    }
  }
  return best ? `{icons.size.${best.key}}` : undefined
}

/**
 * Statically scan source files for all icon imports, usages, and inline SVGs.
 * Pure, deterministic, zero I/O.
 */
export function scanIcons(files: IconSourceFile[], schema?: DesignSystemSchema): IconInventory {
  const targetLibrary = (schema?.icons.library ?? 'lucide').toLowerCase()
  const sortedFiles = [...files].sort((a, b) => a.path.localeCompare(b.path))
  const allUsages: IconUsage[] = []

  for (const f of sortedFiles) {
    if (!isScannablePath(f.path)) continue
    const found = isDartPath(f.path) ? scanDartFile(f) : scanWebFile(f)
    allUsages.push(...found)
  }

  const byKey = new Map<string, IconInventoryEntry>()
  const libraries: Record<string, number> = {}

  for (const u of allUsages) {
    libraries[u.library] = (libraries[u.library] ?? 0) + 1
    const key = `${u.library}:${u.rawName}`
    let entry = byKey.get(key)
    if (!entry) {
      entry = {
        key,
        name: u.rawName,
        canonicalName: canonicalIconName(u.rawName),
        library: u.library,
        importPackage: u.importPackage,
        count: 0,
        files: [],
        usages: [],
        sizes: [],
        strokeWidths: [],
      }
      byKey.set(key, entry)
    }
    entry.count++
    entry.usages.push(u)
    if (!entry.files.includes(u.file)) entry.files.push(u.file)
    if (u.size && !entry.sizes.includes(u.size)) entry.sizes.push(u.size)
    if (u.strokeWidth && !entry.strokeWidths.includes(u.strokeWidth)) entry.strokeWidths.push(u.strokeWidth)
  }

  const entries = [...byKey.values()]
    .map((e) => ({
      ...e,
      files: [...e.files].sort(),
      sizes: [...e.sizes].sort(),
      strokeWidths: [...e.strokeWidths].sort(),
    }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))

  // Consistency checks
  const issues: IconConsistencyIssue[] = []
  const allowedSizesPx = new Set<number>()
  if (schema) {
    for (const raw of Object.values(schema.icons.size)) {
      const px = dimensionToPx(raw)
      if (px !== null) allowedSizesPx.add(px)
    }
  }

  const distinctStrokes = new Set<string>()
  for (const u of allUsages) {
    if (u.strokeWidth) distinctStrokes.add(u.strokeWidth)
  }
  const strokeDrift = distinctStrokes.size > 1

  for (const u of allUsages) {
    if (u.library === 'custom-svg') {
      issues.push({
        kind: 'inline-svg',
        icon: u.rawName,
        file: u.file,
        line: u.line,
        detail: `Inline <svg> detected — consider replacing with a ${targetLibrary} icon.`,
      })
    } else if (u.library !== 'flutter-material' && u.library !== targetLibrary) {
      issues.push({
        kind: 'mixed-library',
        icon: u.rawName,
        file: u.file,
        line: u.line,
        detail: `Uses ${u.library} (${u.importPackage ?? u.library}) instead of configured "${targetLibrary}" library.`,
      })
    }

    if (u.size && allowedSizesPx.size > 0) {
      const parsed = /^\d+(?:\.\d+)?$/.test(u.size) ? Number(u.size) : dimensionToPx(u.size)
      if (parsed !== null && !allowedSizesPx.has(parsed)) {
        issues.push({
          kind: 'off-scale-size',
          icon: u.rawName,
          file: u.file,
          line: u.line,
          detail: `Icon size ${u.size} is outside schema.icons.size scale.`,
          suggestedSizeToken: nearestIconSizeToken(parsed, schema),
        })
      }
    }

    if (strokeDrift && u.strokeWidth) {
      issues.push({
        kind: 'inconsistent-stroke',
        icon: u.rawName,
        file: u.file,
        line: u.line,
        detail: `Mixed strokeWidth values across icons (${[...distinctStrokes].sort().join(', ')}).`,
      })
    }
  }

  return {
    targetLibrary,
    totalUsages: allUsages.length,
    uniqueIcons: entries.length,
    libraries,
    entries,
    issues,
  }
}
