// nestedRadius.ts — deterministic concentric ("double") border-radius math.
//
// When a rounded element (an image, thumbnail, or inset panel) sits inside a
// padded rounded container (a card or modal), optical harmony requires
// concentric corners:
//
//   innerRadius = max(0, outerRadius − inset − borderWidth)
//
// Pure and deterministic: the same formula drives CSS `tokens.css` (using live
// `max(0px, calc(var(--...) - var(--...)))` expressions), Tailwind borderRadius
// utilities, Flutter `AppRadius` logical-px constants, DESIGN.md tables, and
// MCP slices — zero drift across targets.

import type { DesignSystemSchema, NestedRadiusToken } from './types/schema.js'
import { refPath, resolveValue } from './tokenResolver.js'

const ROOT_PX = 16

/** Parse a resolved dimension (`16px`, `1rem`, `8`) to pixels, or null if unparseable. */
export function dimensionToPx(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'string') return null
  const m = value.trim().match(/^(-?\d*\.?\d+)(px|rem|em)?$/)
  if (!m) return null
  const n = parseFloat(m[1])
  if (!Number.isFinite(n)) return null
  return m[2] === 'rem' || m[2] === 'em' ? n * ROOT_PX : n
}

function cleanNum(n: number): number {
  const r = Number(n.toFixed(4))
  return Object.is(r, -0) ? 0 : r
}

function pxLiteral(value: unknown): string {
  return typeof value === 'number' ? `${cleanNum(value)}px` : String(value)
}

/** Convert a `{group.name}` ref (or raw dimension) to its CSS operand (`var(--...)` or literal). */
function toCssOperand(value: unknown, cssPrefix: string): string {
  const path = refPath(value)
  if (path === null) return pxLiteral(value)
  const seg = path.split('.')
  if (seg[0] === 'borders' && seg[1] === 'width' && seg.length > 2) {
    return `var(--${cssPrefix}border-width-${seg.slice(2).join('-')})`
  }
  if (seg[0] === 'rounded' && seg.length > 1) {
    return `var(--${cssPrefix}rounded-${seg.slice(1).join('-')})`
  }
  if (seg[0] === 'spacing' && seg.length > 1) {
    return `var(--${cssPrefix}spacing-${seg.slice(1).join('-')})`
  }
  if (seg[0] === 'nestedRadius' && seg.length > 1) {
    return `var(--${cssPrefix}rounded-nested-${seg.slice(1).join('-')})`
  }
  return pxLiteral(value)
}

export interface ResolvedNestedRadius {
  outerRaw: string
  insetRaw: string
  borderWidthRaw: string | null
  outerPx: number | null
  insetPx: number | null
  borderWidthPx: number
  /** Clamped inner radius in px (`max(0, outerPx - insetPx - borderWidthPx)`), or null if unresolvable. */
  resolvedPx: number | null
  /** Formatted px string (e.g. `8px`), or fallback CSS expression when non-px units couldn't resolve. */
  resolved: string
  /** CSS value preserving token reactivity via `max(0px, calc(...))`. */
  cssValue: string
}

/**
 * Resolve one `NestedRadiusToken` against `schema`.
 *
 * Emits both the exact px magnitude (for Flutter, DESIGN.md, MCP, and live
 * visualizers) and a reactive CSS `max(0px, calc(...))` expression referencing
 * CSS custom properties so breakpoint/theme overrides stay concentric at runtime.
 */
export function resolveNestedRadius(
  schema: DesignSystemSchema,
  token: NestedRadiusToken,
  cssPrefix = schema.export.cssVariablePrefix,
): ResolvedNestedRadius {
  const outerVal = resolveValue(schema, token.outer)
  const insetVal = resolveValue(schema, token.inset)
  const borderVal = token.borderWidth !== undefined ? resolveValue(schema, token.borderWidth) : undefined

  const outerPx = dimensionToPx(outerVal)
  const insetPx = dimensionToPx(insetVal)
  const borderPxParsed = borderVal !== undefined ? dimensionToPx(borderVal) : 0
  const borderWidthPx = borderPxParsed ?? 0

  const hasBorder = token.borderWidth !== undefined && borderWidthPx !== 0

  const outerCss = toCssOperand(token.outer, cssPrefix)
  const insetCss = toCssOperand(token.inset, cssPrefix)
  const borderCss = hasBorder ? toCssOperand(token.borderWidth, cssPrefix) : null

  const cssExpr = borderCss
    ? `max(0px, calc(${outerCss} - ${insetCss} - ${borderCss}))`
    : `max(0px, calc(${outerCss} - ${insetCss}))`

  let resolvedPx: number | null = null
  if (outerPx !== null && insetPx !== null) {
    resolvedPx = cleanNum(Math.max(0, outerPx - insetPx - borderWidthPx))
  }

  return {
    outerRaw: String(token.outer),
    insetRaw: String(token.inset),
    borderWidthRaw: token.borderWidth !== undefined ? String(token.borderWidth) : null,
    outerPx: outerPx !== null ? cleanNum(outerPx) : null,
    insetPx: insetPx !== null ? cleanNum(insetPx) : null,
    borderWidthPx: cleanNum(borderWidthPx),
    resolvedPx,
    resolved: resolvedPx !== null ? `${resolvedPx}px` : cssExpr,
    cssValue: cssExpr,
  }
}

/** Resolve every entry of `schema.nestedRadius` in insertion order. */
export function resolveAllNestedRadii(
  schema: DesignSystemSchema,
  cssPrefix = schema.export.cssVariablePrefix,
): Record<string, ResolvedNestedRadius> {
  const out: Record<string, ResolvedNestedRadius> = {}
  for (const [name, token] of Object.entries(schema.nestedRadius ?? {})) {
    out[name] = resolveNestedRadius(schema, token, cssPrefix)
  }
  return out
}
