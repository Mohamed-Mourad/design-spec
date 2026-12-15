import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { defaultSchema } from '../defaultSchema.js'
import {
  hashComponentSnapshot,
  normalizeComponentSnapshot,
  diffFigmaComponent,
  applyComponentDelta,
  discoverCodeRefs,
  findComponentUsages,
  computeCrossSurfaceImpact,
  formatImpactMarkdown,
  type FigmaComponentSnapshot,
} from './index.js'
import { get_component_diff, get_component_impact } from '../mcp/route.js'

function buttonSnapshot(overrides: Partial<FigmaComponentSnapshot> = {}): FigmaComponentSnapshot {
  return {
    version: 1,
    fileKey: 'AbCdEf123456',
    nodeId: '10:42',
    componentKey: 'btn-lib-key-1',
    name: 'Button',
    blueprintName: 'Button',
    properties: {
      variant: { name: 'variant', type: 'VARIANT', values: ['primary', 'secondary', 'ghost'], defaultValue: 'primary' },
      size: { name: 'size', type: 'VARIANT', values: ['sm', 'md', 'lg'], defaultValue: 'md' },
      disabled: { name: 'disabled', type: 'BOOLEAN', defaultValue: false },
    },
    variants: {
      base: {
        backgroundColor: { value: '{colors.primary}', bindingState: 'bound-variable' },
        textColor: { value: '{colors.on-primary}', bindingState: 'bound-variable' },
        rounded: { value: '{rounded.md}', bindingState: 'bound-variable' },
        paddingX: { value: '{spacing.md}', bindingState: 'bound-variable' },
        paddingY: { value: '{spacing.sm}', bindingState: 'bound-variable' },
        layout: { direction: 'horizontal', mainAlign: 'center', crossAlign: 'center', gap: { value: '{spacing.xs}', bindingState: 'bound-variable' } },
      },
      'variant=secondary': {
        backgroundColor: { value: '{colors.surface-raised}', bindingState: 'bound-variable' },
      },
    },
    anatomy: [
      { slot: 'root', kind: 'frame', children: [{ slot: 'label', kind: 'text' }] },
    ],
    nestedComponents: [],
    icons: [],
    ...overrides,
  }
}

describe('Figma Component IR & canonical hashing', () => {
  it('produces identical SHA-256 hashes regardless of layer renames, nodeId moves, or key ordering', () => {
    const a = buttonSnapshot({ name: 'Button', nodeId: '10:42' })
    const b = buttonSnapshot({
      name: 'Buttons / Primary CTA',
      nodeId: '999:888',
      properties: {
        disabled: { name: 'disabled', type: 'BOOLEAN', defaultValue: false },
        size: { name: 'size', type: 'VARIANT', values: ['lg', 'sm', 'md'], defaultValue: 'md' },
        variant: { name: 'variant', type: 'VARIANT', values: ['ghost', 'primary', 'secondary'], defaultValue: 'primary' },
      },
      variants: {
        'Variant = Secondary': {
          backgroundColor: { value: '{colors.surface-raised}', bindingState: 'bound-variable' },
        },
        base: a.variants.base,
      },
    })

    expect(hashComponentSnapshot(a)).toBe(hashComponentSnapshot(b))
    expect(hashComponentSnapshot(a)).toMatch(/^[0-9a-f]{64}$/)
    expect(diffFigmaComponent(a, b, defaultSchema).changed).toBe(false)
  })

  it('property: shuffling property and variant value order never changes hash', () => {
    fc.assert(
      fc.property(fc.shuffledSubarray(['primary', 'secondary', 'ghost'], { minLength: 3, maxLength: 3 }), (order) => {
        const base = buttonSnapshot()
        const shuffled = buttonSnapshot({
          properties: {
            ...base.properties,
            variant: { name: 'variant', type: 'VARIANT', values: order, defaultValue: 'primary' },
          },
        })
        expect(hashComponentSnapshot(shuffled)).toBe(hashComponentSnapshot(base))
        expect(normalizeComponentSnapshot(shuffled).properties.variant.values).toEqual(['ghost', 'primary', 'secondary'])
      }),
    )
  })
})

describe('diffFigmaComponent — 3-tier classification & schema applicator', () => {
  it('classifies Tier A token edits, Tier B contract/layout edits, and Tier C behavioral/unmapped deltas', () => {
    const prev = buttonSnapshot()
    const next = buttonSnapshot({
      properties: {
        variant: { name: 'variant', type: 'VARIANT', values: ['primary', 'secondary', 'destructive'], defaultValue: 'primary' },
        size: { name: 'size', type: 'VARIANT', values: ['sm', 'md', 'lg', 'xl'], defaultValue: 'md' },
        disabled: { name: 'disabled', type: 'BOOLEAN', defaultValue: false },
        leadingIcon: { name: 'leadingIcon', type: 'INSTANCE_SWAP' },
        state: { name: 'state', type: 'VARIANT', values: ['default', 'dragging'], defaultValue: 'default' },
      },
      variants: {
        base: {
          ...prev.variants.base,
          rounded: { value: '{rounded.lg}', bindingState: 'bound-variable' },
          borderColor: { value: '#123456', bindingState: 'raw-unmapped', raw: '#123456' },
          layout: { ...prev.variants.base.layout!, direction: 'vertical' },
        },
        'variant=secondary': prev.variants['variant=secondary'],
      },
      anatomy: [
        { slot: 'root', kind: 'frame', children: [{ slot: 'icon', kind: 'icon', iconName: 'ArrowRight' }, { slot: 'label', kind: 'text' }] },
      ],
      icons: ['ArrowRight'],
    })

    const report = diffFigmaComponent(prev, next, defaultSchema)
    expect(report.changed).toBe(true)
    expect(report.highestTier).toBe('C')
    expect(report.breaking).toBe(true) // removed `ghost` variant
    expect(report.counts.tierA).toBeGreaterThanOrEqual(1)
    expect(report.counts.tierB).toBeGreaterThanOrEqual(3)
    expect(report.counts.tierC).toBeGreaterThanOrEqual(2)

    expect(report.changes.some((c) => c.tier === 'A' && c.kind === 'token-changed' && c.path === 'variants.base.rounded')).toBe(true)
    expect(report.changes.some((c) => c.tier === 'B' && c.kind === 'variant-value-removed' && c.breaking)).toBe(true)
    expect(report.changes.some((c) => c.tier === 'B' && c.kind === 'slot-added')).toBe(true)
    expect(report.changes.some((c) => c.tier === 'B' && c.kind === 'layout-changed')).toBe(true)
    expect(report.changes.some((c) => c.tier === 'C' && c.kind === 'unmapped-raw-style')).toBe(true)
    expect(report.changes.some((c) => c.tier === 'C' && c.kind === 'anatomy-restructured')).toBe(true)

    const updated = applyComponentDelta(defaultSchema, report, '2026-12-15T00:00:00Z')
    expect(updated.componentBlueprints.Button.tokens.base.rounded).toBe('{rounded.lg}')
    expect(updated.componentBlueprints.Button.sizes).toContain('xl')
    expect(updated.componentBlueprints.Button.props.leadingIcon.type).toBe('slot')
    // Preserves hand-authored docs & examples
    expect(updated.componentBlueprints.Button.dosDonts?.dos.length).toBeGreaterThan(0)
    expect(updated.componentBlueprints.Button.examples.length).toBeGreaterThan(0)
    expect(updated.componentBlueprints.Button.figma?.snapshotHash).toBe(report.currentHash)
  })
})

describe('Cross-surface static code indexer & impact report', () => {
  it('discovers React/Vue/Flutter definitions, flags breaking call sites, and propagates transitive parent impact', () => {
    const prev = buttonSnapshot()
    const next = buttonSnapshot({
      properties: {
        variant: { name: 'variant', type: 'VARIANT', values: ['primary', 'secondary'], defaultValue: 'primary' },
        size: { name: 'size', type: 'VARIANT', values: ['sm', 'md', 'lg'], defaultValue: 'md' },
        disabled: { name: 'disabled', type: 'BOOLEAN', defaultValue: false },
      },
      variants: {
        ...prev.variants,
        base: { ...prev.variants.base, rounded: { value: '{rounded.xl}', bindingState: 'bound-variable' } },
      },
    })
    const cardSnap: FigmaComponentSnapshot = {
      version: 1,
      fileKey: 'AbCdEf123456',
      nodeId: '20:10',
      name: 'Card',
      blueprintName: 'Card',
      properties: {},
      variants: { base: {} },
      anatomy: [{ slot: 'root', kind: 'frame', children: [{ slot: 'cta', kind: 'instance', componentRef: 'Button' }] }],
      nestedComponents: ['Button'],
      icons: [],
    }

    const multiStackSchema = {
      ...defaultSchema,
      export: { ...defaultSchema.export, frameworks: ['react-tailwind', 'vue-css', 'flutter'] as const },
    }
    const btnReport = diffFigmaComponent(prev, next, multiStackSchema)
    const cardReport = diffFigmaComponent(cardSnap, cardSnap, multiStackSchema)
    const nextSchema = applyComponentDelta(multiStackSchema, btnReport, '2026-12-15T00:00:00Z')

    const repoFiles = [
      { path: 'src/ui/Button.tsx', content: `export function Button() { return <button /> }` },
      { path: 'src/ui/CustomCard.tsx', content: `// @design-spec-component Card\nexport function CustomCard() { return <div /> }` },
      { path: 'src/pages/Checkout.tsx', content: `import { Button } from '../ui/Button'\nexport const Checkout = () => <Button variant="ghost" />` },
      { path: 'web/components/Button.vue', content: `<template><button /></template><style scoped>.b{}</style>` },
      { path: 'mobile/lib/widgets/ds_button.dart', content: `class Button extends StatelessWidget {}\n` },
      { path: 'mobile/lib/screens/home.dart', content: `Widget build() => Button(variant: ButtonVariant.ghost);\n` },
    ]

    const refs = discoverCodeRefs(repoFiles, ['Button', 'Card'])
    expect(refs.Button.map((r) => r.path)).toEqual([
      'mobile/lib/widgets/ds_button.dart',
      'src/ui/Button.tsx',
      'web/components/Button.vue',
    ])
    expect(refs.Card.map((r) => r.path)).toEqual(['src/ui/CustomCard.tsx'])

    const usages = findComponentUsages(repoFiles, 'Button', { removedVariants: ['ghost'] })
    expect(usages).toHaveLength(2)
    expect(usages.every((u) => u.breaking)).toBe(true)

    const impact = computeCrossSurfaceImpact(multiStackSchema, nextSchema, [btnReport, cardReport], repoFiles)
    expect(impact.changedComponents).toEqual(['Button'])
    expect(impact.transitivelyImpactedComponents).toEqual(['Card'])
    expect(impact.breaking).toBe(true)
    expect(impact.summary.generatedFiles).toBeGreaterThanOrEqual(3)
    expect(impact.summary.breakingCallSites).toBe(2)

    const md = formatImpactMarkdown(impact)
    expect(md).toContain('BREAKING')
    expect(md).toContain('src/pages/Checkout.tsx')
    expect(md).toContain('mobile/lib/screens/home.dart')

    // MCP slices resolve via alias/name
    expect(get_component_diff([btnReport], 'button')?.component).toBe('Button')
    expect(get_component_impact(impact, 'button')?.breaking).toBe(true)
  })
})
