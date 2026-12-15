// figma/ir.ts — canonical, position-independent Figma Component IR & hashing.
//
// Strips canvas x/y noise, transient layer metadata, and ordering drift so moving
// a component anywhere on a Figma page produces the exact same SHA-256 fingerprint.

import { canonicalStringify, sha256Hex } from './hash.js'

export type FigmaPropertyType = 'VARIANT' | 'BOOLEAN' | 'TEXT' | 'INSTANCE_SWAP'

export interface FigmaPropertyDef {
  name: string
  type: FigmaPropertyType
  values?: string[]
  defaultValue?: string | boolean
  preferredInstances?: string[]
}

export type FigmaBindingState = 'bound-variable' | 'snapped-unbound' | 'raw-unmapped'

export interface FigmaStyleValue {
  /** Resolved `{group.token}` ref when bound/snapped, or raw literal when unmapped. */
  value: string
  bindingState: FigmaBindingState
  /** Original raw hex/px value observed in Figma when unbound. */
  raw?: string
  /** ΔE or px distance when snapped. */
  distance?: number
}

export interface FigmaLayoutSpec {
  direction: 'horizontal' | 'vertical' | 'none'
  wrap?: boolean
  mainAlign?: string
  crossAlign?: string
  paddingTop?: FigmaStyleValue
  paddingRight?: FigmaStyleValue
  paddingBottom?: FigmaStyleValue
  paddingLeft?: FigmaStyleValue
  gap?: FigmaStyleValue
  sizingX?: 'hug' | 'fill' | 'fixed'
  sizingY?: 'hug' | 'fill' | 'fixed'
}

export interface FigmaVariantStyles {
  backgroundColor?: FigmaStyleValue
  textColor?: FigmaStyleValue
  borderColor?: FigmaStyleValue
  borderWidth?: FigmaStyleValue
  rounded?: FigmaStyleValue
  shadow?: FigmaStyleValue
  typography?: FigmaStyleValue
  padding?: FigmaStyleValue
  paddingX?: FigmaStyleValue
  paddingY?: FigmaStyleValue
  width?: FigmaStyleValue
  height?: FigmaStyleValue
  size?: FigmaStyleValue
  layout?: FigmaLayoutSpec
}

export interface FigmaAnatomyNode {
  slot: string
  kind: 'frame' | 'text' | 'instance' | 'icon' | 'vector'
  componentRef?: string
  iconName?: string
  children?: FigmaAnatomyNode[]
}

export interface FigmaComponentSnapshot {
  version: 1
  fileKey: string
  nodeId: string
  componentKey?: string
  name: string
  blueprintName: string
  properties: Record<string, FigmaPropertyDef>
  /** Keyed by canonical variant key (`base` or sorted `k=v,k2=v2`). */
  variants: Record<string, FigmaVariantStyles>
  /** Optional breakpoint-keyed style overrides extracted from Breakpoint/Viewport variants. */
  responsive?: Record<string, FigmaVariantStyles>
  anatomy: FigmaAnatomyNode[]
  /** Sorted unique names of nested mapped Design Spec components used inside this component. */
  nestedComponents: string[]
  /** Sorted unique icon names used inside this component. */
  icons: string[]
}

/** Canonicalize a Figma variant key (`Size=Md, Variant=Primary` → `size=md,variant=primary`). */
export function canonicalVariantKey(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed || trimmed.toLowerCase() === 'base' || trimmed.toLowerCase() === 'default') {
    return trimmed.toLowerCase() || 'base'
  }
  if (!trimmed.includes('=')) return trimmed.toLowerCase()
  return trimmed
    .split(',')
    .map((part) => {
      const [k, ...rest] = part.split('=')
      return `${k.trim().toLowerCase()}=${rest.join('=').trim().toLowerCase()}`
    })
    .filter((p) => !p.startsWith('='))
    .sort()
    .join(',')
}

function normalizeStyleValue(v: FigmaStyleValue | undefined): FigmaStyleValue | undefined {
  if (!v) return undefined
  return {
    value: v.value,
    bindingState: v.bindingState,
    ...(v.raw !== undefined ? { raw: v.raw } : {}),
    ...(v.distance !== undefined ? { distance: Math.round(v.distance * 100) / 100 } : {}),
  }
}

function normalizeLayout(layout: FigmaLayoutSpec | undefined): FigmaLayoutSpec | undefined {
  if (!layout) return undefined
  return {
    direction: layout.direction,
    ...(layout.wrap !== undefined ? { wrap: layout.wrap } : {}),
    ...(layout.mainAlign ? { mainAlign: layout.mainAlign } : {}),
    ...(layout.crossAlign ? { crossAlign: layout.crossAlign } : {}),
    ...(layout.paddingTop ? { paddingTop: normalizeStyleValue(layout.paddingTop) } : {}),
    ...(layout.paddingRight ? { paddingRight: normalizeStyleValue(layout.paddingRight) } : {}),
    ...(layout.paddingBottom ? { paddingBottom: normalizeStyleValue(layout.paddingBottom) } : {}),
    ...(layout.paddingLeft ? { paddingLeft: normalizeStyleValue(layout.paddingLeft) } : {}),
    ...(layout.gap ? { gap: normalizeStyleValue(layout.gap) } : {}),
    ...(layout.sizingX ? { sizingX: layout.sizingX } : {}),
    ...(layout.sizingY ? { sizingY: layout.sizingY } : {}),
  }
}

function normalizeVariantStyles(s: FigmaVariantStyles): FigmaVariantStyles {
  const out: FigmaVariantStyles = {}
  const keys = [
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
  for (const k of keys) {
    const val = normalizeStyleValue(s[k])
    if (val) out[k] = val
  }
  const layout = normalizeLayout(s.layout)
  if (layout) out.layout = layout
  return out
}

function normalizeAnatomy(nodes: FigmaAnatomyNode[]): FigmaAnatomyNode[] {
  return nodes.map((n) => ({
    slot: n.slot.trim(),
    kind: n.kind,
    ...(n.componentRef ? { componentRef: n.componentRef } : {}),
    ...(n.iconName ? { iconName: n.iconName } : {}),
    ...(n.children && n.children.length > 0 ? { children: normalizeAnatomy(n.children) } : {}),
  }))
}

/**
 * Produce a clean, canonically ordered FigmaComponentSnapshot.
 * Excludes any accidental extra/canvas properties (`x`, `y`, `absoluteBoundingBox`).
 */
export function normalizeComponentSnapshot(snap: FigmaComponentSnapshot): FigmaComponentSnapshot {
  const properties: Record<string, FigmaPropertyDef> = {}
  for (const key of Object.keys(snap.properties).sort()) {
    const p = snap.properties[key]
    properties[key] = {
      name: p.name.trim(),
      type: p.type,
      ...(p.values ? { values: [...new Set(p.values.map((v) => v.trim()))].sort() } : {}),
      ...(p.defaultValue !== undefined ? { defaultValue: p.defaultValue } : {}),
      ...(p.preferredInstances ? { preferredInstances: [...new Set(p.preferredInstances)].sort() } : {}),
    }
  }

  const variants: Record<string, FigmaVariantStyles> = {}
  for (const rawKey of Object.keys(snap.variants).sort()) {
    const key = canonicalVariantKey(rawKey)
    variants[key] = normalizeVariantStyles(snap.variants[rawKey])
  }

  let responsive: Record<string, FigmaVariantStyles> | undefined
  if (snap.responsive && Object.keys(snap.responsive).length > 0) {
    responsive = {}
    for (const bp of Object.keys(snap.responsive).sort()) {
      responsive[bp] = normalizeVariantStyles(snap.responsive[bp])
    }
  }

  return {
    version: 1,
    fileKey: snap.fileKey,
    nodeId: snap.nodeId,
    ...(snap.componentKey ? { componentKey: snap.componentKey } : {}),
    name: snap.name.trim(),
    blueprintName: snap.blueprintName.trim(),
    properties,
    variants,
    ...(responsive ? { responsive } : {}),
    anatomy: normalizeAnatomy(snap.anatomy),
    nestedComponents: [...new Set(snap.nestedComponents)].sort(),
    icons: [...new Set(snap.icons)].sort(),
  }
}

/**
 * Deterministic SHA-256 fingerprint of a FigmaComponentSnapshot.
 * Ignores canvas display-name/node-position drift (hashes semantic contract only).
 */
export function hashComponentSnapshot(snap: FigmaComponentSnapshot): string {
  const norm = normalizeComponentSnapshot(snap)
  // Exclude informational display `name` & file-local `nodeId` from semantic fingerprint
  // so renaming a layer or copying across pages without changing tokens/props/anatomy
  // produces the exact same semantic hash.
  const semantic = {
    version: norm.version,
    blueprintName: norm.blueprintName,
    properties: norm.properties,
    variants: norm.variants,
    responsive: norm.responsive,
    anatomy: norm.anatomy,
    nestedComponents: norm.nestedComponents,
    icons: norm.icons,
  }
  return sha256Hex(canonicalStringify(semantic))
}
