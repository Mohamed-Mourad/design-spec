// figma/impact.ts — zero-config static cross-surface code indexer & impact resolver.
//
// Maps changed Figma components & tokens across every configured surface:
//   1. Generated files (compileAll byte-for-byte diff across all 5 stacks + docs)
//   2. Hand-authored bound component definitions (explicit codeRefs, pragmas, auto-discovery)
//   3. Production call sites across React (.tsx/.jsx), Vue (.vue), and Flutter (.dart)
//   4. Transitive impact: nested components (Badge -> Card) & shared token cascades

import type { ComponentCodeRef, DesignSystemSchema, FrameworkStack } from '../types/schema.js'
import { compileAll } from '../compile.js'
import type { ChangeTier, ComponentChangeReport } from './diff.js'

export interface CodeSurfaceFile {
  path: string
  content: string
}

export interface ComponentUsageSite {
  file: string
  /** 1-based line number */
  line: number
  stack: FrameworkStack
  snippet: string
  usedProps: string[]
  usedVariants: string[]
  /** True when the usage passes a prop or variant value removed/broken in the Figma diff. */
  breaking: boolean
  reason?: string
}

export interface SurfaceImpactItem {
  surface: FrameworkStack | 'docs' | 'tokens'
  path: string
  kind: 'generated' | 'bound-definition' | 'call-site'
  component: string
  tier: ChangeTier
  breaking: boolean
  lines?: number[]
  summary: string
}

export interface CrossSurfaceImpactReport {
  changedComponents: string[]
  transitivelyImpactedComponents: string[]
  breaking: boolean
  summary: {
    generatedFiles: number
    boundDefinitions: number
    callSites: number
    breakingCallSites: number
  }
  bySurface: Record<string, SurfaceImpactItem[]>
  items: SurfaceImpactItem[]
  usages: Record<string, ComponentUsageSite[]>
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function stackForPath(path: string, content: string): FrameworkStack {
  if (path.endsWith('.dart')) return 'flutter'
  if (path.endsWith('.vue')) {
    return /<style\b/.test(content) ? 'vue-css' : 'vue-tailwind'
  }
  return /import\s+['"][^'"]+\.css['"]/.test(content) ? 'react-css' : 'react-tailwind'
}

function isGeneratedPath(path: string): boolean {
  const norm = path.replace(/\\/g, '/')
  return (
    norm.startsWith('components/react-tailwind/') ||
    norm.startsWith('components/react-css/') ||
    norm.startsWith('components/vue-tailwind/') ||
    norm.startsWith('components/vue-css/') ||
    norm.startsWith('lib/widgets/') ||
    norm.startsWith('lib/theme/') ||
    norm === 'DESIGN.md' ||
    norm === 'SKILL.md' ||
    norm === 'tokens.css' ||
    norm === 'tailwind.config.js'
  )
}

function lineAt(content: string, offset: number): number {
  let line = 1
  for (let i = 0; i < offset; i++) {
    if (content.charCodeAt(i) === 10) line++
  }
  return line
}

function baseStem(path: string): string {
  const norm = path.replace(/\\/g, '/')
  const file = norm.slice(norm.lastIndexOf('/') + 1)
  return file.replace(/\.[^.]+$/, '')
}

function toSnake(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[-\s]+/g, '_')
    .toLowerCase()
}

/**
 * Zero-config static discovery of component definition files across React, Vue, and Flutter.
 * Checks: (1) explicit bindings, (2) inline `// @design-spec-component <Name>` pragmas,
 * and (3) exported symbol / filename matches.
 */
export function discoverCodeRefs(
  files: CodeSurfaceFile[],
  blueprintNames: string[],
  explicitMap: Record<string, ComponentCodeRef[]> = {},
): Record<string, ComponentCodeRef[]> {
  const result: Record<string, ComponentCodeRef[]> = {}
  const seen = new Map<string, Set<string>>()

  const add = (comp: string, ref: ComponentCodeRef) => {
    const key = `${ref.stack}:${ref.path}`
    let set = seen.get(comp)
    if (!set) {
      set = new Set()
      seen.set(comp, set)
    }
    if (set.has(key)) return
    set.add(key)
    result[comp] = [...(result[comp] ?? []), ref]
  }

  for (const [comp, refs] of Object.entries(explicitMap)) {
    for (const r of refs) add(comp, r)
  }

  const sortedFiles = [...files].sort((a, b) => a.path.localeCompare(b.path))
  const lowerToBlueprint = new Map(blueprintNames.map((b) => [b.toLowerCase(), b]))
  const snakeToBlueprint = new Map(blueprintNames.map((b) => [toSnake(b), b]))

  for (const f of sortedFiles) {
    if (isGeneratedPath(f.path)) continue
    if (!/\.(tsx|jsx|ts|vue|dart)$/.test(f.path)) continue
    if (/\.test\.|\.spec\.|_test\.dart$/.test(f.path)) continue

    const stack = stackForPath(f.path, f.content)

    // 1. Explicit inline pragma: `// @design-spec-component Button` or `<!-- @design-spec-component Button -->`
    const pragmaRe = /@design-spec-component\s+([A-Za-z][A-Za-z0-9_-]*)/g
    let pm: RegExpExecArray | null
    while ((pm = pragmaRe.exec(f.content)) !== null) {
      const target = lowerToBlueprint.get(pm[1].toLowerCase()) ?? pm[1]
      add(target, { stack, path: f.path, symbol: target })
    }

    // 2. React / TS exported component declaration or exact filename match
    const stem = baseStem(f.path)
    if (f.path.endsWith('.vue')) {
      const match = lowerToBlueprint.get(stem.toLowerCase())
      if (match) add(match, { stack, path: f.path, symbol: match })
    } else if (f.path.endsWith('.dart')) {
      const classRe = /\bclass\s+([A-Z][A-Za-z0-9_]*)\s+extends\s+(?:StatelessWidget|StatefulWidget)\b/g
      let cm: RegExpExecArray | null
      while ((cm = classRe.exec(f.content)) !== null) {
        const match = lowerToBlueprint.get(cm[1].toLowerCase())
        if (match) add(match, { stack: 'flutter', path: f.path, symbol: cm[1] })
      }
      const stemMatch = snakeToBlueprint.get(stem.toLowerCase())
      if (stemMatch && !result[stemMatch]?.some((r) => r.path === f.path)) {
        add(stemMatch, { stack: 'flutter', path: f.path, symbol: stemMatch })
      }
    } else {
      const declRe = /export\s+(?:default\s+)?(?:function|const|class)\s+([A-Z][A-Za-z0-9_]*)\b/g
      let dm: RegExpExecArray | null
      while ((dm = declRe.exec(f.content)) !== null) {
        const match = lowerToBlueprint.get(dm[1].toLowerCase())
        if (match) add(match, { stack, path: f.path, symbol: dm[1] })
      }
    }
  }

  return result
}

/**
 * Scan React, Vue, and Flutter files for call sites rendering a given component.
 * Captures props and variant literals passed so breaking Figma changes flag exact lines.
 */
export function findComponentUsages(
  files: CodeSurfaceFile[],
  componentName: string,
  breakingHints?: { removedProps?: string[]; removedVariants?: string[] },
): ComponentUsageSite[] {
  const sites: ComponentUsageSite[] = []
  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path))
  const removedProps = new Set(breakingHints?.removedProps ?? [])
  const removedVariants = new Set(breakingHints?.removedVariants ?? [])
  const esc = escapeRegExp(componentName)

  for (const f of sorted) {
    if (isGeneratedPath(f.path)) continue
    if (!/\.(tsx|jsx|vue|dart)$/.test(f.path)) continue
    if (/\.test\.|\.spec\.|_test\.dart$/.test(f.path)) continue

    const stack = stackForPath(f.path, f.content)
    const lines = f.content.split(/\r?\n/)

    if (f.path.endsWith('.dart')) {
      const re = new RegExp(`(?<!class\\s)(?<!const\\s)(?:const\\s+)?\\b${esc}\\s*\\(([^)]*)\\)`, 'g')
      let m: RegExpExecArray | null
      while ((m = re.exec(f.content)) !== null) {
        // Skip constructor definition inside `class Button`
        const before = f.content.slice(Math.max(0, m.index - 40), m.index)
        if (/\bclass\s+$/.test(before) || /\bsuper\./.test(m[1])) continue
        const line = lineAt(f.content, m.index)
        const args = m[1] ?? ''
        const usedProps = [...args.matchAll(/\b([a-zA-Z_][a-zA-Z0-9_]*)\s*:/g)].map((x) => x[1])
        const usedVariants = [...args.matchAll(new RegExp(`${esc}Variant\\.([a-zA-Z0-9_]+)`, 'g'))].map((x) => x[1])
        const brokenProp = usedProps.find((p) => removedProps.has(p))
        const brokenVar = usedVariants.find((v) => removedVariants.has(v))
        sites.push({
          file: f.path,
          line,
          stack: 'flutter',
          snippet: (lines[line - 1] ?? '').trim().slice(0, 120),
          usedProps: [...new Set(usedProps)].sort(),
          usedVariants: [...new Set(usedVariants)].sort(),
          breaking: Boolean(brokenProp || brokenVar),
          ...(brokenProp
            ? { reason: `Passes removed prop "${brokenProp}".` }
            : brokenVar
              ? { reason: `Uses removed variant "${brokenVar}".` }
              : {}),
        })
      }
      continue
    }

    // React / Vue JSX/template tags: `<Button variant="ghost" loading />`
    const tagRe = new RegExp(`<${esc}(?=[\\s/>])([^>]*)>`, 'g')
    let m: RegExpExecArray | null
    while ((m = tagRe.exec(f.content)) !== null) {
      const line = lineAt(f.content, m.index)
      const attrs = m[1] ?? ''
      const usedProps = [...attrs.matchAll(/(?:^|\s):?([a-zA-Z_][a-zA-Z0-9_-]*)(?=[\s=/>]|$)/g)]
        .map((x) => x[1])
        .filter((p) => !['class', 'className', 'style', 'key', 'ref'].includes(p))
      const usedVariants: string[] = []
      const varMatch = /\bvariant\s*=\s*(?:\{\s*['"]([^'"]+)['"]\s*\}|['"]([^'"]+)['"])/.exec(attrs)
      const vVal = varMatch?.[1] ?? varMatch?.[2]
      if (vVal) usedVariants.push(vVal)

      const brokenProp = usedProps.find((p) => removedProps.has(p))
      const brokenVar = usedVariants.find((v) => removedVariants.has(v))
      sites.push({
        file: f.path,
        line,
        stack,
        snippet: (lines[line - 1] ?? '').trim().slice(0, 120),
        usedProps: [...new Set(usedProps)].sort(),
        usedVariants,
        breaking: Boolean(brokenProp || brokenVar),
        ...(brokenProp
          ? { reason: `Passes removed prop "${brokenProp}".` }
          : brokenVar
            ? { reason: `Uses removed variant "${brokenVar}".` }
            : {}),
      })
    }
  }

  return sites
}

function surfaceForGeneratedFile(filename: string): FrameworkStack | 'docs' | 'tokens' {
  if (filename.startsWith('components/react-tailwind/')) return 'react-tailwind'
  if (filename.startsWith('components/react-css/')) return 'react-css'
  if (filename.startsWith('components/vue-tailwind/')) return 'vue-tailwind'
  if (filename.startsWith('components/vue-css/')) return 'vue-css'
  if (filename.startsWith('lib/')) return 'flutter'
  if (filename.endsWith('.md')) return 'docs'
  return 'tokens'
}

/**
 * Compute the complete deterministic Cross-Surface Impact Report across generated
 * outputs, bound production component files, and call sites in React, Vue, and Flutter.
 */
export function computeCrossSurfaceImpact(
  prevSchema: DesignSystemSchema,
  nextSchema: DesignSystemSchema,
  reports: ComponentChangeReport[],
  repoFiles: CodeSurfaceFile[] = [],
  explicitMap: Record<string, ComponentCodeRef[]> = {},
): CrossSurfaceImpactReport {
  const activeReports = reports.filter((r) => r.changed)
  const changedComponents = activeReports.map((r) => r.blueprintName).sort()
  const changedSet = new Set(changedComponents)

  // Transitive parent components (any snapshot in `reports` whose `nestedComponents` references a changed component)
  const transitiveSet = new Set<string>()
  for (const r of reports) {
    if (changedSet.has(r.blueprintName)) continue
    if (r.nextSnapshot.nestedComponents.some((child) => changedSet.has(child))) {
      transitiveSet.add(r.blueprintName)
    }
  }
  const transitivelyImpactedComponents = [...transitiveSet].sort()

  const items: SurfaceImpactItem[] = []
  const usages: Record<string, ComponentUsageSite[]> = {}

  // 1. Exact generated artifact diff across all configured stacks
  const prevCompiled = new Map(compileAll(prevSchema).map((f) => [f.filename, f.content]))
  const nextCompiled = compileAll(nextSchema)
  for (const f of nextCompiled) {
    const before = prevCompiled.get(f.filename)
    if (before === f.content) continue
    const surface = surfaceForGeneratedFile(f.filename)
    const matchedComp =
      changedComponents.find((c) => f.filename.toLowerCase().includes(c.toLowerCase())) ??
      changedComponents[0] ??
      'schema'
    const report = activeReports.find((r) => r.blueprintName === matchedComp)
    items.push({
      surface,
      path: f.filename,
      kind: 'generated',
      component: matchedComp,
      tier: report?.highestTier === 'B' ? 'B' : 'A',
      breaking: Boolean(report?.breaking),
      summary: before === undefined ? `Created generated ${surface} artifact` : `Auto-recompiled ${surface} artifact`,
    })
  }

  // 2. Merge explicit schema figma.codeRefs + explicitMap + static auto-discovery
  const mergedExplicit: Record<string, ComponentCodeRef[]> = { ...explicitMap }
  for (const [bpName, bp] of Object.entries(nextSchema.componentBlueprints)) {
    if (bp.figma?.codeRefs?.length) {
      mergedExplicit[bpName] = [...(mergedExplicit[bpName] ?? []), ...bp.figma.codeRefs]
    }
  }
  const allTargets = [...changedComponents, ...transitivelyImpactedComponents]
  const discovered = discoverCodeRefs(repoFiles, allTargets, mergedExplicit)

  // 3. Bound production component definitions + call sites
  let breakingCallSites = 0
  let totalCallSites = 0

  for (const report of activeReports) {
    const comp = report.blueprintName
    const tier: ChangeTier = report.highestTier ?? 'A'
    const refs = discovered[comp] ?? []
    for (const ref of refs) {
      items.push({
        surface: ref.stack,
        path: ref.path,
        kind: 'bound-definition',
        component: comp,
        tier,
        breaking: report.breaking,
        summary:
          tier === 'A'
            ? `Token/style update on ${comp} (${report.counts.tierA} Tier A change${report.counts.tierA === 1 ? '' : 's'})`
            : tier === 'B'
              ? `Contract update on ${comp} (${report.counts.tierB} Tier B change${report.counts.tierB === 1 ? '' : 's'})`
              : `Behavioral/visual update on ${comp} (${report.counts.tierC} Tier C delta${report.counts.tierC === 1 ? '' : 's'})`,
      })
    }

    const removedProps = report.changes
      .filter((c) => c.kind === 'prop-removed' || c.kind === 'slot-removed')
      .map((c) => c.path.replace(/^properties\./, ''))
    const removedVariants = report.changes
      .filter((c) => c.kind === 'variant-value-removed')
      .map((c) => String(c.before ?? ''))
      .filter(Boolean)

    const foundUsages = findComponentUsages(repoFiles, comp, { removedProps, removedVariants })
    usages[comp] = foundUsages
    totalCallSites += foundUsages.length

    // Group call sites per file for a concise surface matrix
    const byFile = new Map<string, ComponentUsageSite[]>()
    for (const u of foundUsages) {
      byFile.set(u.file, [...(byFile.get(u.file) ?? []), u])
    }
    for (const [file, fileSites] of byFile.entries()) {
      const hasBreaking = fileSites.some((s) => s.breaking)
      if (hasBreaking) breakingCallSites += fileSites.filter((s) => s.breaking).length
      if (!hasBreaking && tier === 'A') continue // Pure Tier A token updates don't require call-site edits
      items.push({
        surface: fileSites[0].stack,
        path: file,
        kind: 'call-site',
        component: comp,
        tier: hasBreaking ? 'B' : tier,
        breaking: hasBreaking,
        lines: fileSites.map((s) => s.line),
        summary: hasBreaking
          ? `Breaking call site (${fileSites.find((s) => s.breaking)?.reason ?? 'API changed'})`
          : `${fileSites.length} usage${fileSites.length === 1 ? '' : 's'} of ${comp} to review`,
      })
    }
  }

  for (const parent of transitivelyImpactedComponents) {
    for (const ref of discovered[parent] ?? []) {
      items.push({
        surface: ref.stack,
        path: ref.path,
        kind: 'bound-definition',
        component: parent,
        tier: 'C',
        breaking: false,
        summary: `Transitively impacted parent component (contains changed child component)`,
      })
    }
  }

  const bySurface: Record<string, SurfaceImpactItem[]> = {}
  for (const item of items) {
    bySurface[item.surface] = [...(bySurface[item.surface] ?? []), item]
  }

  return {
    changedComponents,
    transitivelyImpactedComponents,
    breaking: activeReports.some((r) => r.breaking) || breakingCallSites > 0,
    summary: {
      generatedFiles: items.filter((i) => i.kind === 'generated').length,
      boundDefinitions: items.filter((i) => i.kind === 'bound-definition').length,
      callSites: totalCallSites,
      breakingCallSites,
    },
    bySurface,
    items,
    usages,
  }
}

/** Format a CrossSurfaceImpactReport as a compact PR description / CLI markdown checklist. */
export function formatImpactMarkdown(report: CrossSurfaceImpactReport): string {
  const lines: string[] = ['## Cross-Surface Figma Component Impact', '']
  if (report.changedComponents.length === 0) {
    lines.push('No semantic component changes detected.')
    return lines.join('\n')
  }
  lines.push(
    `- **Changed components:** ${report.changedComponents.map((c) => `\`${c}\``).join(', ')}`,
    `- **Generated artifacts updated (Tier A/B):** ${report.summary.generatedFiles}`,
    `- **Bound production components:** ${report.summary.boundDefinitions}`,
    `- **Call sites scanned:** ${report.summary.callSites}${report.summary.breakingCallSites > 0 ? ` (**${report.summary.breakingCallSites} breaking**)` : ''}`,
    '',
  )
  for (const [surface, surfaceItems] of Object.entries(report.bySurface).sort(([a], [b]) => a.localeCompare(b))) {
    lines.push(`### ${surface}`)
    for (const item of surfaceItems) {
      const box = item.kind === 'generated' ? '[x]' : '[ ]'
      const lineRef = item.lines?.length ? `:${item.lines.join(',')}` : ''
      const flag = item.breaking ? ' **BREAKING**' : ''
      lines.push(`- ${box} \`${item.path}${lineRef}\` (Tier ${item.tier}${flag}) — ${item.summary}`)
    }
    lines.push('')
  }
  return lines.join('\n').trim()
}
