import { describe, it, expect } from 'vitest'
import { defaultSchema } from './defaultSchema.js'
import { resolveNestedRadius, resolveAllNestedRadii } from './nestedRadius.js'
import { tokensCss } from './cssVars.js'
import { compileTailwind } from './tailwind.js'
import { compileDesignMd } from './designMd.js'
import { compileSkillMd } from './skillMd.js'
import { compileFlutterSpacing } from './flutter/spacing.js'
import { tokenToClass, tokenToCss } from './components/shared.js'
import { get_layout_system } from './mcp/route.js'

describe('nestedRadius — concentric / double border radius', () => {
  it('computes inner = max(0, outer - inset - borderWidth) deterministically', () => {
    const r = resolveNestedRadius(defaultSchema, {
      outer: '{rounded.xl}',
      inset: '{spacing.sm}',
    })
    expect(r.outerPx).toBe(16)
    expect(r.insetPx).toBe(8)
    expect(r.borderWidthPx).toBe(0)
    expect(r.resolvedPx).toBe(8)
    expect(r.resolved).toBe('8px')
    expect(r.cssValue).toBe('max(0px, calc(var(--rounded-xl) - var(--spacing-sm)))')
  })

  it('subtracts optional borderWidth and clamps negative results to 0px', () => {
    const withBorder = resolveNestedRadius(defaultSchema, {
      outer: '{rounded.xl}',
      inset: '{spacing.sm}',
      borderWidth: '{borders.width.md}',
    })
    expect(withBorder.resolvedPx).toBe(6)
    expect(withBorder.cssValue).toBe(
      'max(0px, calc(var(--rounded-xl) - var(--spacing-sm) - var(--border-width-md)))',
    )

    const clamped = resolveNestedRadius(defaultSchema, {
      outer: '{rounded.sm}', // 4px
      inset: '{spacing.md}', // 16px
    })
    expect(clamped.resolvedPx).toBe(0)
    expect(clamped.resolved).toBe('0px')
  })

  it('handles literal dimensions and rem units', () => {
    const lit = resolveNestedRadius(defaultSchema, { outer: '1.5rem', inset: '8px' })
    expect(lit.outerPx).toBe(24)
    expect(lit.insetPx).toBe(8)
    expect(lit.resolvedPx).toBe(16)
    expect(lit.cssValue).toBe('max(0px, calc(1.5rem - 8px))')
  })

  it('emits CSS custom properties, Tailwind borderRadius keys, Flutter constants, DESIGN.md, SKILL.md, and MCP layout slice', () => {
    const css = tokensCss(defaultSchema)
    expect(css).toContain('--rounded-nested-card-media: max(0px, calc(var(--rounded-xl) - var(--spacing-sm)));')

    const tw = compileTailwind(defaultSchema).find((f) => f.filename === 'tailwind.config.js')!.content
    expect(tw).toContain("'nested-card-media': 'var(--rounded-nested-card-media)',")

    const dart = compileFlutterSpacing(defaultSchema).content
    expect(dart).toContain('static const double nestedCardMedia = 8;')

    const designMd = compileDesignMd(defaultSchema)
    expect(designMd).toContain('### Concentric (Nested) Radius')
    expect(designMd).toContain('| card-media | `{rounded.xl}` | `{spacing.sm}` | 8px |')

    const skillMd = compileSkillMd(defaultSchema)
    expect(skillMd).toContain('nestedRadius')

    const layout = get_layout_system(defaultSchema)
    expect(layout.rounded.xl).toBe('16px')
    expect(layout.nestedRadius?.['card-media'].resolved).toBe('8px')

    expect(tokenToClass('rounded', '{nestedRadius.card-media}')).toBe('rounded-nested-card-media')
    expect(tokenToCss('rounded', '{nestedRadius.card-media}', '')).toEqual([
      'border-radius: var(--rounded-nested-card-media);',
    ])

    const all = resolveAllNestedRadii(defaultSchema)
    expect(Object.keys(all)).toEqual(['card-media', 'card-inset', 'modal-media', 'control-inner'])
  })
})
