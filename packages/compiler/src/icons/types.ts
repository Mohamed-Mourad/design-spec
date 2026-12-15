// icons/types.ts — pure types for the static icon inventory & deterministic replacer.

export type IconLibrary =
  | 'lucide'
  | 'heroicons'
  | 'tabler'
  | 'react-icons'
  | 'material'
  | 'flutter-material'
  | 'custom-svg'

export interface IconSourceFile {
  path: string
  content: string
}

export interface IconUsage {
  file: string
  /** 1-based line number */
  line: number
  /** 1-based column number */
  column: number
  /** Exported symbol name (e.g. `ArrowRight`, `CheckCircleIcon`, `arrow_back`, `inline-svg`) */
  rawName: string
  /** Local identifier in the file (matches `rawName` unless aliased with `as`) */
  importedAs: string
  library: IconLibrary
  importPackage?: string
  size?: string
  strokeWidth?: string
}

export interface IconInventoryEntry {
  /** Stable key: `${library}:${rawName}` */
  key: string
  name: string
  /** Kebab-case normalized glyph name (`ArrowRight` / `arrow_right` → `arrow-right`) */
  canonicalName: string
  library: IconLibrary
  importPackage?: string
  count: number
  files: string[]
  usages: IconUsage[]
  sizes: string[]
  strokeWidths: string[]
}

export type IconConsistencyIssueKind =
  | 'mixed-library'
  | 'inline-svg'
  | 'off-scale-size'
  | 'inconsistent-stroke'

export interface IconConsistencyIssue {
  kind: IconConsistencyIssueKind
  icon: string
  file: string
  line: number
  detail: string
  suggestedSizeToken?: string
}

export interface IconInventory {
  targetLibrary: string
  totalUsages: number
  uniqueIcons: number
  libraries: Record<string, number>
  entries: IconInventoryEntry[]
  issues: IconConsistencyIssue[]
}

export interface IconSwapRule {
  /** Source icon symbol name (e.g. `Trash` or `TrashIcon` or `delete_outline`) */
  from: string
  /** Target icon symbol name (e.g. `Trash2` or `delete`) */
  to: string
  /** Optional library filter so swaps only affect a specific source library */
  fromLibrary?: IconLibrary
  /** Optional target library when migrating across icon packages */
  toLibrary?: IconLibrary
  /** Optional explicit import package override (e.g. `@lucide/vue` or `lucide-react`) */
  toPackage?: string
  /** Optional size attribute/prop to normalize on rewritten usages (e.g. `16`) */
  size?: string
  /** Optional strokeWidth attribute/prop to normalize on rewritten usages (e.g. `1.75`) */
  strokeWidth?: string
}

export interface IconFilePatch {
  path: string
  before: string
  after: string
  replacements: number
}

export interface IconReplacementPlan {
  swaps: IconSwapRule[]
  files: IconFilePatch[]
  totalReplacements: number
}
