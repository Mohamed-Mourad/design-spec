// figma/diff.ts — deterministic 3-tier (A / B / C) Figma component diff & schema applicator.
//
// Tier A (0 LLM tokens): pure token / style / responsive changes -> auto-compilable.
// Tier B (0 LLM tokens for types & impact): prop / variant / slot / Auto-Layout API deltas.
// Tier C (~1–5% context handoff): behavioral states, anatomy restructures, unmapped raw values.

import type { ComponentBlueprint, ComponentTokenGroup, DesignSystemSchema, PropDefinition } from '../types/schema.js'
import { canonicalStringify } from './hash.js'
import {
  hashComponentSnapshot,
  normalizeComponentSnapshot,
  type FigmaAnatomyNode,
  type FigmaComponentSnapshot,
  type FigmaPropertyDef,
  type FigmaStyleValue,
  type FigmaVariantStyles,
} from './ir.js'

export type ChangeTier = 'A' | 'B' | 'C'

export type ComponentChangeKind =
  // Tier A — auto-compilable style/token deltas
  | 'token-changed'
  | 'variant-style-changed'
  | 'responsive-style-changed'
  | 'style-variant-added'
  | 'style-variant-removed'
  | 'unbound-snapped'
  // Tier B — typed API / structural contract deltas
  | 'prop-added'
  | 'prop-removed'
  | 'prop-type-changed'
  | 'prop-default-changed'
  | 'variant-value-added'
  | 'variant-value-removed'
  | 'slot-added'
  | 'slot-removed'
  | 'layout-changed'
  // Tier C — behavioral / custom visual deltas (surgical agent handoff)
  | 'state-added'
  | 'state-removed'
  | 'anatomy-restructured'
  | 'unmapped-raw-style'
  | 'nested-component-changed'
  | 'icon-slot-changed'

export interface ComponentFieldChange {
  tier: ChangeTier
  kind: ComponentChangeKind
  path: string
  before?: unknown
  after?: unknown
  breaking: boolean
  summary: string
}

export interface ComponentChangeReport {
  blueprintName: string
  figmaName: string
  nodeId: string
  componentKey?: string
  previousHash?: string
  currentHash: string
  changed: boolean
  highestTier: ChangeTier | null
  breaking: boolean
  counts: { tierA: number; tierB: number; tierC: number }
  changes: ComponentFieldChange[]
  nextSnapshot: FigmaComponentSnapshot
}

const STYLE_PROPS = [
  'backgroundColor',
  'textColor',
  'borderColor',
  'borderWidth',
  'rounded',
  'shadow',
  'typography',
  'padding',
  'paddingX',
  'paddingY',
  'width',
  'height',
  'size',
] as const

const TIER_RANK: Record<ChangeTier, number> = { A: 1, B: 2, C: 3 }

function flattenAnatomySlots(nodes: FigmaAnatomyNode[], out: string[] = []): string[] {
  for (const n of nodes) {
    out.push(n.slot)
    if (n.children) flattenAnatomySlots(n.children, out)
  }
  return out
}

function diffStyles(
  prefix: string,
  prev: FigmaVariantStyles | undefined,
  next: FigmaVariantStyles | undefined,
  isResponsive: boolean,
  changes: ComponentFieldChange[],
): void {
  for (const prop of STYLE_PROPS) {
    const a: FigmaStyleValue | undefined = prev?.[prop]
    const b: FigmaStyleValue | undefined = next?.[prop]
    if (a?.value === b?.value && a?.bindingState === b?.bindingState) continue
    if (!a && !b) continue

    const path = `${prefix}.${prop}`
    if (b?.bindingState === 'raw-unmapped') {
      changes.push({
        tier: 'C',
        kind: 'unmapped-raw-style',
        path,
        before: a?.value,
        after: b.value,
        breaking: false,
        summary: `Unmapped raw ${prop} "${b.value}" on ${prefix} (outside token snap tolerance).`,
      })
      continue
    }

    if (b?.bindingState === 'snapped-unbound' && a?.value === b.value) {
      changes.push({
        tier: 'A',
        kind: 'unbound-snapped',
        path,
        before: a?.value,
        after: b.value,
        breaking: false,
        summary: `${prefix}.${prop} matches ${b.value} (unbound in Figma — pin to variable).`,
      })
      continue
    }

    const kind = isResponsive
      ? 'responsive-style-changed'
      : prefix === 'variants.base'
        ? 'token-changed'
        : 'variant-style-changed'
    changes.push({
      tier: 'A',
      kind,
      path,
      before: a?.value,
      after: b?.value,
      breaking: false,
      summary: `${prefix}.${prop}: ${a?.value ?? '(unset)'} → ${b?.value ?? '(removed)'}`,
    })
  }

  // Auto-Layout structural diff (Tier B when direction/alignment/sizing changes; Tier A when only padding/gap token changes)
  const la = prev?.layout
  const lb = next?.layout
  if (canonicalStringify(la) !== canonicalStringify(lb)) {
    const structuralKeys = ['direction', 'wrap', 'mainAlign', 'crossAlign', 'sizingX', 'sizingY'] as const
    for (const k of structuralKeys) {
      if (la?.[k] !== lb?.[k]) {
        changes.push({
          tier: 'B',
          kind: 'layout-changed',
          path: `${prefix}.layout.${k}`,
          before: la?.[k],
          after: lb?.[k],
          breaking: false,
          summary: `Auto-Layout ${k} changed on ${prefix}: ${String(la?.[k] ?? 'unset')} → ${String(lb?.[k] ?? 'unset')}`,
        })
      }
    }
    const spatialKeys = ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'gap'] as const
    for (const k of spatialKeys) {
      const sa = la?.[k]
      const sb = lb?.[k]
      if (sa?.value === sb?.value) continue
      if (sb?.bindingState === 'raw-unmapped') {
        changes.push({
          tier: 'C',
          kind: 'unmapped-raw-style',
          path: `${prefix}.layout.${k}`,
          before: sa?.value,
          after: sb.value,
          breaking: false,
          summary: `Unmapped raw Auto-Layout ${k} "${sb.value}" on ${prefix}.`,
        })
      } else {
        changes.push({
          tier: 'A',
          kind: isResponsive ? 'responsive-style-changed' : 'token-changed',
          path: `${prefix}.layout.${k}`,
          before: sa?.value,
          after: sb?.value,
          breaking: false,
          summary: `Auto-Layout ${k} on ${prefix}: ${sa?.value ?? '(unset)'} → ${sb?.value ?? '(removed)'}`,
        })
      }
    }
  }
}

function isStateProperty(name: string): boolean {
  return /^(state|interaction|interactive)$/i.test(name.trim())
}

function diffProperties(
  prevProps: Record<string, FigmaPropertyDef>,
  nextProps: Record<string, FigmaPropertyDef>,
  changes: ComponentFieldChange[],
): void {
  const allKeys = [...new Set([...Object.keys(prevProps), ...Object.keys(nextProps)])].sort()
  for (const key of allKeys) {
    const a = prevProps[key]
    const b = nextProps[key]
    if (!a && b) {
      if (b.type === 'INSTANCE_SWAP') {
        changes.push({
          tier: 'B',
          kind: 'slot-added',
          path: `properties.${key}`,
          after: b,
          breaking: false,
          summary: `Added slot property "${b.name}" (INSTANCE_SWAP).`,
        })
      } else {
        changes.push({
          tier: 'B',
          kind: 'prop-added',
          path: `properties.${key}`,
          after: b,
          breaking: false,
          summary: `Added ${b.type} property "${b.name}"${b.values ? ` (${b.values.join(' | ')})` : ''}.`,
        })
      }
      continue
    }
    if (a && !b) {
      changes.push({
        tier: 'B',
        kind: a.type === 'INSTANCE_SWAP' ? 'slot-removed' : 'prop-removed',
        path: `properties.${key}`,
        before: a,
        breaking: true,
        summary: `Removed ${a.type} property "${a.name}" (breaking).`,
      })
      continue
    }
    if (!a || !b) continue

    if (a.type !== b.type) {
      changes.push({
        tier: 'B',
        kind: 'prop-type-changed',
        path: `properties.${key}.type`,
        before: a.type,
        after: b.type,
        breaking: true,
        summary: `Property "${key}" changed type: ${a.type} → ${b.type} (breaking).`,
      })
      continue
    }

    if (a.defaultValue !== b.defaultValue) {
      changes.push({
        tier: 'B',
        kind: 'prop-default-changed',
        path: `properties.${key}.defaultValue`,
        before: a.defaultValue,
        after: b.defaultValue,
        breaking: false,
        summary: `Property "${key}" default: ${String(a.defaultValue)} → ${String(b.defaultValue)}.`,
      })
    }

    if (a.type === 'VARIANT' && b.type === 'VARIANT') {
      const prevVals = new Set(a.values ?? [])
      const nextVals = new Set(b.values ?? [])
      const isState = isStateProperty(key)
      for (const v of [...nextVals].sort()) {
        if (!prevVals.has(v)) {
          changes.push({
            tier: isState ? 'C' : 'B',
            kind: isState ? 'state-added' : 'variant-value-added',
            path: `properties.${key}.values.${v}`,
            after: v,
            breaking: false,
            summary: isState
              ? `Added interactive state "${v}" (requires runtime interaction behavior).`
              : `Added ${key} option "${v}".`,
          })
        }
      }
      for (const v of [...prevVals].sort()) {
        if (!nextVals.has(v)) {
          changes.push({
            tier: isState ? 'C' : 'B',
            kind: isState ? 'state-removed' : 'variant-value-removed',
            path: `properties.${key}.values.${v}`,
            before: v,
            breaking: true,
            summary: isState
              ? `Removed interactive state "${v}" (breaking).`
              : `Removed ${key} option "${v}" (breaking).`,
          })
        }
      }
    }
  }
}

/**
 * Pure deterministic diff between two canonical FigmaComponentSnapshots.
 * Pass `prev = null` on initial sync to classify the full baseline contract.
 */
export function diffFigmaComponent(
  prev: FigmaComponentSnapshot | null,
  nextRaw: FigmaComponentSnapshot,
  _schema?: DesignSystemSchema,
): ComponentChangeReport {
  const next = normalizeComponentSnapshot(nextRaw)
  const prevNorm = prev ? normalizeComponentSnapshot(prev) : null
  const previousHash = prevNorm ? hashComponentSnapshot(prevNorm) : undefined
  const currentHash = hashComponentSnapshot(next)

  if (previousHash && previousHash === currentHash) {
    return {
      blueprintName: next.blueprintName,
      figmaName: next.name,
      nodeId: next.nodeId,
      ...(next.componentKey ? { componentKey: next.componentKey } : {}),
      previousHash,
      currentHash,
      changed: false,
      highestTier: null,
      breaking: false,
      counts: { tierA: 0, tierB: 0, tierC: 0 },
      changes: [],
      nextSnapshot: next,
    }
  }

  const changes: ComponentFieldChange[] = []

  // 1. Properties (variants, booleans, text, instance swaps, states)
  diffProperties(prevNorm?.properties ?? {}, next.properties, changes)

  // 2. Variant styles & Auto-Layout
  const prevVars = prevNorm?.variants ?? {}
  const nextVars = next.variants
  const allVariantKeys = [...new Set([...Object.keys(prevVars), ...Object.keys(nextVars)])].sort()
  for (const vk of allVariantKeys) {
    if (!prevVars[vk] && nextVars[vk]) {
      if (prevNorm !== null) {
        changes.push({
          tier: 'A',
          kind: 'style-variant-added',
          path: `variants.${vk}`,
          after: nextVars[vk],
          breaking: false,
          summary: `Added style variant "${vk}".`,
        })
      }
      diffStyles(`variants.${vk}`, undefined, nextVars[vk], false, changes)
    } else if (prevVars[vk] && !nextVars[vk]) {
      changes.push({
        tier: 'A',
        kind: 'style-variant-removed',
        path: `variants.${vk}`,
        before: prevVars[vk],
        breaking: true,
        summary: `Removed style variant "${vk}".`,
      })
    } else {
      diffStyles(`variants.${vk}`, prevVars[vk], nextVars[vk], false, changes)
    }
  }

  // 3. Responsive breakpoint overrides
  const prevResp = prevNorm?.responsive ?? {}
  const nextResp = next.responsive ?? {}
  const allBps = [...new Set([...Object.keys(prevResp), ...Object.keys(nextResp)])].sort()
  for (const bp of allBps) {
    diffStyles(`responsive.${bp}`, prevResp[bp], nextResp[bp], true, changes)
  }

  // 4. Anatomy structure
  if (prevNorm && canonicalStringify(prevNorm.anatomy) !== canonicalStringify(next.anatomy)) {
    const prevSlots = flattenAnatomySlots(prevNorm.anatomy)
    const nextSlots = flattenAnatomySlots(next.anatomy)
    changes.push({
      tier: 'C',
      kind: 'anatomy-restructured',
      path: 'anatomy',
      before: prevSlots,
      after: nextSlots,
      breaking: prevSlots.some((s) => !nextSlots.includes(s)),
      summary: `Component anatomy changed: [${prevSlots.join(' › ')}] → [${nextSlots.join(' › ')}]`,
    })
  }

  // 5. Nested mapped components & icon slots
  if (prevNorm && canonicalStringify(prevNorm.nestedComponents) !== canonicalStringify(next.nestedComponents)) {
    changes.push({
      tier: 'C',
      kind: 'nested-component-changed',
      path: 'nestedComponents',
      before: prevNorm.nestedComponents,
      after: next.nestedComponents,
      breaking: false,
      summary: `Nested components changed: [${prevNorm.nestedComponents.join(', ')}] → [${next.nestedComponents.join(', ')}]`,
    })
  }
  if (prevNorm && canonicalStringify(prevNorm.icons) !== canonicalStringify(next.icons)) {
    changes.push({
      tier: 'C',
      kind: 'icon-slot-changed',
      path: 'icons',
      before: prevNorm.icons,
      after: next.icons,
      breaking: false,
      summary: `Icon slots changed: [${prevNorm.icons.join(', ')}] → [${next.icons.join(', ')}]`,
    })
  }

  const counts = {
    tierA: changes.filter((c) => c.tier === 'A').length,
    tierB: changes.filter((c) => c.tier === 'B').length,
    tierC: changes.filter((c) => c.tier === 'C').length,
  }
  let highestTier: ChangeTier | null = null
  for (const c of changes) {
    if (highestTier === null || TIER_RANK[c.tier] > TIER_RANK[highestTier]) highestTier = c.tier
  }

  return {
    blueprintName: next.blueprintName,
    figmaName: next.name,
    nodeId: next.nodeId,
    ...(next.componentKey ? { componentKey: next.componentKey } : {}),
    ...(previousHash ? { previousHash } : {}),
    currentHash,
    changed: changes.length > 0 || previousHash !== currentHash,
    highestTier,
    breaking: changes.some((c) => c.breaking),
    counts,
    changes,
    nextSnapshot: next,
  }
}

function variantStylesToTokenGroup(styles: FigmaVariantStyles): ComponentTokenGroup {
  const out: ComponentTokenGroup = {}
  for (const prop of STYLE_PROPS) {
    const val = styles[prop]
    if (val && val.bindingState !== 'raw-unmapped') {
      ;(out as Record<string, unknown>)[prop] = val.value
    }
  }
  // Map uniform Auto-Layout padding/gap into token group when explicit padding isn't already set
  if (styles.layout) {
    const { paddingTop, paddingRight, paddingBottom, paddingLeft, gap } = styles.layout
    if (!out.padding && paddingTop && paddingRight && paddingBottom && paddingLeft) {
      if (
        paddingTop.value === paddingBottom.value &&
        paddingLeft.value === paddingRight.value
      ) {
        if (paddingTop.value === paddingLeft.value && paddingTop.bindingState !== 'raw-unmapped') {
          out.padding = paddingTop.value as ComponentTokenGroup['padding']
        } else {
          if (paddingLeft.bindingState !== 'raw-unmapped') out.paddingX = paddingLeft.value as ComponentTokenGroup['paddingX']
          if (paddingTop.bindingState !== 'raw-unmapped') out.paddingY = paddingTop.value as ComponentTokenGroup['paddingY']
        }
      }
    }
    if (gap && gap.bindingState !== 'raw-unmapped') {
      out.gap = gap.value
    }
  }
  return out
}

function figmaPropToPropDef(def: FigmaPropertyDef): PropDefinition {
  switch (def.type) {
    case 'VARIANT':
      return {
        type: 'enum',
        values: def.values ?? [],
        ...(def.defaultValue !== undefined ? { default: def.defaultValue } : {}),
      }
    case 'BOOLEAN':
      return {
        type: 'boolean',
        default: def.defaultValue === true,
      }
    case 'INSTANCE_SWAP':
      return {
        type: 'slot',
        description: `Figma instance slot (${def.name})`,
      }
    case 'TEXT':
    default:
      return {
        type: 'string',
        ...(def.defaultValue !== undefined ? { default: def.defaultValue } : {}),
      }
  }
}

/**
 * Purely apply Tier A (style/token/responsive) and Tier B (props/variants/anatomy)
 * updates from a Figma ComponentChangeReport onto a DesignSystemSchema clone.
 * Preserves hand-authored `dosDonts`, `examples`, and unrelated props.
 */
export function applyComponentDelta(
  schema: DesignSystemSchema,
  report: ComponentChangeReport,
  syncedAt = new Date().toISOString(),
): DesignSystemSchema {
  const next: DesignSystemSchema = JSON.parse(JSON.stringify(schema)) as DesignSystemSchema
  const snap = report.nextSnapshot
  const name = snap.blueprintName
  const existing: ComponentBlueprint | undefined = next.componentBlueprints[name]

  // Build updated props, merging Figma properties onto existing blueprint props
  const propMap = existing?.figma?.propMap ?? {}
  const props: Record<string, PropDefinition> = { ...(existing?.props ?? {}) }
  let variants = [...(existing?.variants ?? ['default'])]
  let sizes = [...(existing?.sizes ?? [])]
  let states = [...(existing?.states ?? ['default'])]

  for (const [rawKey, def] of Object.entries(snap.properties)) {
    const mappedName = propMap[rawKey] ?? rawKey.trim().replace(/\s+/g, '')
    const lower = mappedName.toLowerCase()
    if (def.type === 'VARIANT' && lower === 'variant' && def.values?.length) {
      variants = [...def.values]
      props.variant = figmaPropToPropDef(def)
    } else if (def.type === 'VARIANT' && lower === 'size' && def.values?.length) {
      sizes = [...def.values]
      props.size = figmaPropToPropDef(def)
    } else if (def.type === 'VARIANT' && isStateProperty(lower) && def.values?.length) {
      states = [...def.values]
    } else {
      props[mappedName] = figmaPropToPropDef(def)
    }
  }

  // Merge base + variant token groups
  const tokens: ComponentBlueprint['tokens'] = {
    ...(existing?.tokens ?? { base: {} }),
    base: {
      ...(existing?.tokens.base ?? {}),
      ...(snap.variants.base ? variantStylesToTokenGroup(snap.variants.base) : {}),
    },
  }
  for (const [vk, style] of Object.entries(snap.variants)) {
    if (vk === 'base') continue
    // Extract simple variant name from `variant=secondary` or direct key `secondary`
    const simpleMatch = /^variant=([a-z0-9-]+)$/.exec(vk)
    const targetKey = simpleMatch ? simpleMatch[1] : vk
    const group = variantStylesToTokenGroup(style)
    if (Object.keys(group).length > 0) {
      tokens[targetKey] = { ...(tokens[targetKey] ?? {}), ...group }
    }
  }

  // Merge responsive breakpoint overrides
  let responsive = existing?.responsive ? { ...existing.responsive } : undefined
  if (snap.responsive && Object.keys(snap.responsive).length > 0) {
    responsive = responsive ?? {}
    for (const [bpKey, style] of Object.entries(snap.responsive)) {
      const tok = variantStylesToTokenGroup(style)
      if (Object.keys(tok).length > 0) {
        responsive[bpKey] = {
          ...(responsive[bpKey] ?? {}),
          tokens: { ...(responsive[bpKey]?.tokens ?? {}), ...tok },
        }
      }
    }
  }

  const anatomy = snap.anatomy.length > 0 ? [...new Set(flattenAnatomySlots(snap.anatomy))] : existing?.anatomy ?? ['root']

  next.componentBlueprints[name] = {
    name,
    description: existing?.description ?? `Synced from Figma component "${snap.name}".`,
    category: existing?.category ?? 'layout',
    variants,
    sizes,
    states,
    anatomy,
    props,
    tokens,
    examples: existing?.examples ?? [{ label: 'Default', props: {} }],
    ...(existing?.dosDonts ? { dosDonts: existing.dosDonts } : {}),
    ...(responsive ? { responsive } : {}),
    figma: {
      ...(existing?.figma ?? {}),
      fileKey: snap.fileKey,
      nodeId: snap.nodeId,
      ...(snap.componentKey ? { componentKey: snap.componentKey } : {}),
      name: snap.name,
      snapshotHash: report.currentHash,
      lastSyncedAt: syncedAt,
    },
  }

  return next
}
