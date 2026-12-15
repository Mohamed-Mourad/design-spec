import { describe, it, expect } from 'vitest'
import { defaultSchema } from '../defaultSchema.js'
import { scanIcons, planIconReplacements, applyIconReplacements } from './index.js'
import { get_icon_inventory } from '../mcp/route.js'

describe('scanIcons — static multi-stack icon inventory', () => {
  it('scans React (Lucide + Heroicons), Vue (@lucide/vue), Flutter (Icons.*), and inline SVGs', () => {
    const files = [
      {
        path: 'src/Header.tsx',
        content: `import { ArrowRight, Trash as DeleteIcon } from 'lucide-react'\nimport { BellIcon } from '@heroicons/react/24/outline'\nexport function Header() {\n  return <div><ArrowRight size={16} strokeWidth={2} /><DeleteIcon size={18} /><BellIcon /></div>\n}\n`,
      },
      {
        path: 'src/Toolbar.vue',
        content: `<script setup lang="ts">\nimport { ArrowRight } from '@lucide/vue'\n</script>\n<template>\n  <ArrowRight :size="16" :stroke-width="1.5" />\n  <svg aria-label="custom-spark" width="24" height="24"><path d="M0 0" /></svg>\n</template>\n`,
      },
      {
        path: 'lib/nav.dart',
        content: `Widget build() => Icon(Icons.arrow_back, size: 20);\n`,
      },
    ]

    const inv = scanIcons(files, defaultSchema)
    expect(inv.targetLibrary).toBe('lucide')
    expect(inv.totalUsages).toBe(6)
    expect(inv.libraries.lucide).toBe(3)
    expect(inv.libraries.heroicons).toBe(1)
    expect(inv.libraries['custom-svg']).toBe(1)
    expect(inv.libraries['flutter-material']).toBe(1)

    const arrow = inv.entries.find((e) => e.name === 'ArrowRight')!
    expect(arrow.count).toBe(2)
    expect(arrow.files).toEqual(['src/Header.tsx', 'src/Toolbar.vue'])

    // Flags mixed library, inline SVG, off-scale size (18px), and inconsistent strokeWidth (2 vs 1.5)
    expect(inv.issues.some((i) => i.kind === 'mixed-library' && i.icon === 'BellIcon')).toBe(true)
    expect(inv.issues.some((i) => i.kind === 'inline-svg')).toBe(true)
    expect(inv.issues.some((i) => i.kind === 'off-scale-size' && i.icon === 'Trash')).toBe(true)
    expect(inv.issues.some((i) => i.kind === 'inconsistent-stroke')).toBe(true)

    const mcpSlice = get_icon_inventory(inv)
    expect(mcpSlice.uniqueIcons).toBe(inv.uniqueIcons)
    expect(mcpSlice.icons[0].name).toBe('ArrowRight')
  })
})

describe('planIconReplacements & applyIconReplacements', () => {
  it('deterministically rewrites same-library, cross-library, and Flutter swaps idempotently', () => {
    const files = [
      {
        path: 'src/Actions.tsx',
        content: `import { Trash, Check } from 'lucide-react'\nimport { BellIcon } from '@heroicons/react/24/outline'\nexport function Actions() {\n  return <><Trash size={14} /><BellIcon /><Check /></>\n}\n`,
      },
      {
        path: 'lib/actions.dart',
        content: `const icon = Icon(Icons.delete_outline);\n`,
      },
    ]

    const swaps = [
      { from: 'Trash', to: 'Trash2', size: '16' },
      { from: 'BellIcon', to: 'Bell', fromLibrary: 'heroicons' as const, toLibrary: 'lucide' as const },
      { from: 'delete_outline', to: 'delete', fromLibrary: 'flutter-material' as const },
    ]

    const first = applyIconReplacements(files, swaps)
    expect(first.plan.files).toHaveLength(2)
    const actionsAfter = first.files.find((f) => f.path === 'src/Actions.tsx')!.content
    expect(actionsAfter).toContain(`import { Trash2, Check, Bell } from 'lucide-react'`)
    expect(actionsAfter).not.toContain('@heroicons/react')
    expect(actionsAfter).toContain('<Trash2 size={16} />')
    expect(actionsAfter).toContain('<Bell />')

    const dartAfter = first.files.find((f) => f.path === 'lib/actions.dart')!.content
    expect(dartAfter).toContain('Icons.delete')
    expect(dartAfter).not.toContain('Icons.delete_outline')

    // Idempotent: re-running yields 0 further patches
    const second = planIconReplacements(first.files, swaps)
    expect(second.files).toHaveLength(0)
    expect(second.totalReplacements).toBe(0)
  })
})
