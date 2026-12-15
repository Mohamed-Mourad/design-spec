// icons/replace.ts — pure, idempotent deterministic icon replacement planner & codemod.
//
// Given source files and a list of IconSwapRules (e.g. Trash -> Trash2, or
// Heroicons CheckCircleIcon -> Lucide CircleCheck), deterministically rewrites
// imports, JSX/Vue component tags, and Flutter `Icons.*` references. Zero LLM calls.

import { classifyIconPackage } from './scan.js'
import type { IconFilePatch, IconLibrary, IconReplacementPlan, IconSourceFile, IconSwapRule } from './types.js'

const DEFAULT_PACKAGE_FOR_LIBRARY: Record<Exclude<IconLibrary, 'custom-svg'>, { react: string; vue: string; dart: string }> = {
  lucide: { react: 'lucide-react', vue: '@lucide/vue', dart: 'package:flutter/material.dart' },
  heroicons: { react: '@heroicons/react/24/outline', vue: '@heroicons/vue/24/outline', dart: 'package:flutter/material.dart' },
  tabler: { react: '@tabler/icons-react', vue: '@tabler/icons-vue', dart: 'package:flutter/material.dart' },
  'react-icons': { react: 'react-icons/fi', vue: 'react-icons/fi', dart: 'package:flutter/material.dart' },
  material: { react: '@mui/icons-material', vue: '@mui/icons-material', dart: 'package:flutter/material.dart' },
  'flutter-material': { react: 'lucide-react', vue: '@lucide/vue', dart: 'package:flutter/material.dart' },
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function defaultPackageFor(lib: IconLibrary, path: string): string | null {
  if (lib === 'custom-svg') return null
  const entry = DEFAULT_PACKAGE_FOR_LIBRARY[lib]
  if (path.endsWith('.vue')) return entry.vue
  if (path.endsWith('.dart')) return entry.dart
  return entry.react
}

function rewriteDartFile(content: string, swaps: IconSwapRule[]): { after: string; replacements: number } {
  let after = content
  let replacements = 0
  for (const swap of swaps) {
    if (swap.fromLibrary && swap.fromLibrary !== 'flutter-material') continue
    if (swap.from === swap.to) continue
    const re = new RegExp(`\\bIcons\\.${escapeRegExp(swap.from)}\\b`, 'g')
    after = after.replace(re, () => {
      replacements++
      return `Icons.${swap.to}`
    })
  }
  return { after, replacements }
}

interface ParsedSpec {
  rawName: string
  localName: string
}

function parseSpecifiers(body: string): ParsedSpec[] {
  const out: ParsedSpec[] = []
  for (const part of body.split(',')) {
    const cleaned = part.trim()
    if (!cleaned) continue
    const m = /^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/.exec(cleaned)
    if (m) out.push({ rawName: m[1], localName: m[2] })
    else out.push({ rawName: cleaned, localName: cleaned })
  }
  return out
}

function formatSpecifiers(specs: ParsedSpec[]): string {
  const seen = new Set<string>()
  const unique: ParsedSpec[] = []
  for (const s of specs) {
    const key = `${s.rawName}=>${s.localName}`
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(s)
  }
  return unique.map((s) => (s.rawName === s.localName ? s.rawName : `${s.rawName} as ${s.localName}`)).join(', ')
}

function rewriteWebFile(path: string, content: string, swaps: IconSwapRule[]): { after: string; replacements: number } {
  const importRe = /import\s+(?!type\b)\{([\s\S]*?)\}\s+from\s+(['"])([^'"]+)\2;?/g
  let replacements = 0

  // Track identifier renames in this file (oldLocalName -> newLocalName) plus extra target-package imports to add.
  const localRenames = new Map<string, { to: string; swap: IconSwapRule }>()
  const extraImports = new Map<string, ParsedSpec[]>()

  const afterImports = content.replace(importRe, (full, body: string, quote: string, pkg: string) => {
    const sourceLib = classifyIconPackage(pkg)
    if (!sourceLib) return full

    const specs = parseSpecifiers(body)
    const kept: ParsedSpec[] = []
    let changedThisImport = false

    for (const spec of specs) {
      const rule = swaps.find(
        (s) => s.from === spec.rawName && (!s.fromLibrary || s.fromLibrary === sourceLib),
      )
      if (!rule) {
        kept.push(spec)
        continue
      }

      const targetPkg = rule.toPackage ?? (rule.toLibrary && rule.toLibrary !== sourceLib ? defaultPackageFor(rule.toLibrary, path) : pkg)
      const isCrossPackage = Boolean(targetPkg && targetPkg !== pkg)
      const nameChanged = rule.to !== spec.rawName
      if (!isCrossPackage && !nameChanged && !rule.size && !rule.strokeWidth) {
        kept.push(spec)
        continue
      }

      changedThisImport = true
      const newLocal = spec.localName === spec.rawName ? rule.to : spec.localName
      if (newLocal !== spec.localName || rule.size || rule.strokeWidth) {
        localRenames.set(spec.localName, { to: newLocal, swap: rule })
      }
      if (isCrossPackage && targetPkg) {
        const list = extraImports.get(targetPkg) ?? []
        list.push({ rawName: rule.to, localName: newLocal })
        extraImports.set(targetPkg, list)
        replacements++
      } else {
        kept.push({ rawName: rule.to, localName: newLocal })
        if (nameChanged) replacements++
      }
    }

    if (!changedThisImport) return full
    if (kept.length === 0) return ''
    const semi = full.endsWith(';') ? ';' : ''
    return `import { ${formatSpecifiers(kept)} } from ${quote}${pkg}${quote}${semi}`
  })

  let out = afterImports
  // Merge or insert cross-package target imports cleanly
  for (const [targetPkg, addedSpecs] of extraImports.entries()) {
    const existingPkgRe = new RegExp(
      `import\\s+(?!type\\b)\\{([\\s\\S]*?)\\}\\s+from\\s+(['"])${escapeRegExp(targetPkg)}\\2;?`,
    )
    if (existingPkgRe.test(out)) {
      out = out.replace(existingPkgRe, (full, body: string, quote: string) => {
        const merged = [...parseSpecifiers(body), ...addedSpecs]
        const semi = full.endsWith(';') ? ';' : ''
        return `import { ${formatSpecifiers(merged)} } from ${quote}${targetPkg}${quote}${semi}`
      })
    } else {
      const importLine = `import { ${formatSpecifiers(addedSpecs)} } from '${targetPkg}'\n`
      // Place inside <script setup> for Vue SFCs, or at top of file for TS/JS/TSX
      const scriptMatch = /<script\b[^>]*>\r?\n/.exec(out)
      if (scriptMatch) {
        const idx = scriptMatch.index + scriptMatch[0].length
        out = out.slice(0, idx) + importLine + out.slice(idx)
      } else {
        out = importLine + out
      }
    }
  }

  // Clean up any blank lines left behind by removed empty imports
  out = out.replace(/^\r?\n(?=\r?\n)/gm, '')

  // Rewrite JSX / Vue usages & identifier references
  for (const [oldLocal, { to: newLocal, swap }] of localRenames.entries()) {
    // 1. Opening/self-closing tags: <OldIcon ...> or <OldIcon ... />
    const openTagRe = new RegExp(`<${escapeRegExp(oldLocal)}(?=[\\s/>])([^>]*)>`, 'g')
    out = out.replace(openTagRe, (_full, attrs: string) => {
      let nextAttrs = attrs
      if (swap.size) {
        const sizeAttr = path.endsWith('.vue') ? `:size="${swap.size}"` : `size={${swap.size}}`
        if (/(?::)?size\s*=\s*(?:\{[^}]+\}|['"][^'"]+['"])/.test(nextAttrs)) {
          nextAttrs = nextAttrs.replace(/(?::)?size\s*=\s*(?:\{[^}]+\}|['"][^'"]+['"])/, sizeAttr)
        } else {
          nextAttrs = nextAttrs.endsWith('/') ? ` ${sizeAttr} /` : ` ${sizeAttr}${nextAttrs}`
        }
      }
      if (swap.strokeWidth) {
        const swAttr = path.endsWith('.vue') ? `:stroke-width="${swap.strokeWidth}"` : `strokeWidth={${swap.strokeWidth}}`
        if (/(?::)?(?:strokeWidth|stroke-width)\s*=\s*(?:\{[^}]+\}|['"][^'"]+['"])/.test(nextAttrs)) {
          nextAttrs = nextAttrs.replace(/(?::)?(?:strokeWidth|stroke-width)\s*=\s*(?:\{[^}]+\}|['"][^'"]+['"])/, swAttr)
        } else {
          nextAttrs = nextAttrs.endsWith('/') ? ` ${swAttr} /` : ` ${swAttr}${nextAttrs}`
        }
      }
      if (oldLocal !== newLocal) replacements++
      return `<${newLocal}${nextAttrs}>`
    })

    // 2. Closing tags: </OldIcon>
    if (oldLocal !== newLocal) {
      const closeTagRe = new RegExp(`</${escapeRegExp(oldLocal)}>`, 'g')
      out = out.replace(closeTagRe, `</${newLocal}>`)

      // 3. Standalone identifier references outside import lines (e.g. `icon: OldIcon`, `:is="OldIcon"`)
      const lines = out.split('\n')
      const identRe = new RegExp(`\\b${escapeRegExp(oldLocal)}\\b`, 'g')
      out = lines
        .map((line) => {
          if (/^\s*import\s/.test(line)) return line
          return line.replace(identRe, () => {
            replacements++
            return newLocal
          })
        })
        .join('\n')
    }
  }

  return { after: out, replacements }
}

/**
 * Compute a deterministic, idempotent replacement plan across source files.
 * Only files whose content actually changes are returned.
 */
export function planIconReplacements(files: IconSourceFile[], swaps: IconSwapRule[]): IconReplacementPlan {
  if (swaps.length === 0) return { swaps: [], files: [], totalReplacements: 0 }
  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path))
  const patches: IconFilePatch[] = []
  let totalReplacements = 0

  for (const f of sorted) {
    const res = f.path.endsWith('.dart')
      ? rewriteDartFile(f.content, swaps)
      : rewriteWebFile(f.path, f.content, swaps)
    if (res.after !== f.content) {
      patches.push({
        path: f.path,
        before: f.content,
        after: res.after,
        replacements: Math.max(1, res.replacements),
      })
      totalReplacements += Math.max(1, res.replacements)
    }
  }

  return { swaps, files: patches, totalReplacements }
}

/** Convenience helper returning updated file copies after applying icon swaps. */
export function applyIconReplacements(files: IconSourceFile[], swaps: IconSwapRule[]): {
  files: IconSourceFile[]
  plan: IconReplacementPlan
} {
  const plan = planIconReplacements(files, swaps)
  const byPath = new Map(plan.files.map((p) => [p.path, p.after]))
  return {
    files: files.map((f) => ({ path: f.path, content: byPath.get(f.path) ?? f.content })),
    plan,
  }
}
