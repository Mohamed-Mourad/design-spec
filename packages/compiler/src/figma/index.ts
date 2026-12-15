export { sha256Hex, canonicalStringify } from './hash.js'
export {
  canonicalVariantKey,
  normalizeComponentSnapshot,
  hashComponentSnapshot,
} from './ir.js'
export type {
  FigmaPropertyType,
  FigmaPropertyDef,
  FigmaBindingState,
  FigmaStyleValue,
  FigmaLayoutSpec,
  FigmaVariantStyles,
  FigmaAnatomyNode,
  FigmaComponentSnapshot,
} from './ir.js'
export { diffFigmaComponent, applyComponentDelta } from './diff.js'
export type {
  ChangeTier,
  ComponentChangeKind,
  ComponentFieldChange,
  ComponentChangeReport,
} from './diff.js'
export {
  discoverCodeRefs,
  findComponentUsages,
  computeCrossSurfaceImpact,
  formatImpactMarkdown,
} from './impact.js'
export type {
  CodeSurfaceFile,
  ComponentUsageSite,
  SurfaceImpactItem,
  CrossSurfaceImpactReport,
} from './impact.js'
