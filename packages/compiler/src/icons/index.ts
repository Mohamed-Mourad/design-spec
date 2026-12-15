export { scanIcons, classifyIconPackage, canonicalIconName } from './scan.js'
export { planIconReplacements, applyIconReplacements } from './replace.js'
export type {
  IconLibrary,
  IconSourceFile,
  IconUsage,
  IconInventoryEntry,
  IconConsistencyIssueKind,
  IconConsistencyIssue,
  IconInventory,
  IconSwapRule,
  IconFilePatch,
  IconReplacementPlan,
} from './types.js'
