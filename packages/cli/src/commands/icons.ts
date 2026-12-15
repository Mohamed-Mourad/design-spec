// commands/icons.ts — static icon contact-sheet inventory & deterministic replacer.
//
// `design-spec icons` — scan all icon imports, Flutter Icons.*, and inline SVGs.
// `design-spec icons replace <from> <to>` — deterministically rewrite across the repo.
// `design-spec icons apply <plan.json>` — apply an exported swap plan from the Web Contact Sheet.

import type { Command } from 'commander'
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import {
  planIconReplacements,
  scanIcons,
  type IconLibrary,
  type IconSwapRule,
} from '@design-spec/compiler'
import { action } from '../run.js'
import { findSchema, loadSchema } from '../project.js'
import { isPlanMode, stageWrite } from '../plan.js'
import { collectProjectSourceFiles } from '../sourceFiles.js'
import { CliError, ExitCode } from '../errors.js'
import * as ui from '../ui.js'

export function registerIcons(program: Command): void {
  const cmd = program
    .command('icons')
    .description('scan every used icon across the repo and apply deterministic replacements')
    .action(
      action(async () => {
        const cwd = process.cwd()
        const hasSchema = Boolean(findSchema(cwd))
        const loaded = hasSchema ? await loadSchema(cwd) : null
        const root = loaded?.root ?? cwd
        const files = await collectProjectSourceFiles(root, loaded?.schema)
        const inventory = scanIcons(files, loaded?.schema)

        ui.json({ ok: true, ...inventory })

        if (inventory.totalUsages === 0) {
          ui.info('No icon usages found in this project.')
          return
        }

        ui.success(
          `Found ${inventory.uniqueIcons} unique icon(s) (${inventory.totalUsages} total usage(s)) across ${Object.keys(inventory.libraries).join(', ')}.`,
        )
        for (const e of inventory.entries.slice(0, 30)) {
          const sizes = e.sizes.length ? ` · sizes: ${e.sizes.join(',')}` : ''
          ui.info(`  ${e.name} [${e.library}] ×${e.count} (${e.files.length} file${e.files.length === 1 ? '' : 's'}${sizes})`)
        }
        if (inventory.entries.length > 30) {
          ui.info(`  … and ${inventory.entries.length - 30} more (use --json for full manifest)`)
        }
        if (inventory.issues.length > 0) {
          ui.warn(`${inventory.issues.length} consistency issue(s) found (mixed libraries, inline SVGs, or off-scale sizes).`)
        }
      }),
    )

  cmd
    .command('replace <from> <to>')
    .description('deterministically replace one icon across all project files (0 LLM tokens)')
    .option('--from-library <lib>', 'restrict source icon library (lucide|heroicons|tabler|react-icons|material|flutter-material)')
    .option('--to-library <lib>', 'target icon library when migrating across libraries')
    .option('--to-package <pkg>', 'explicit import package override (e.g. lucide-react or @lucide/vue)')
    .option('--size <size>', 'normalize icon size attribute on rewritten usages (e.g. 16)')
    .option('--stroke-width <width>', 'normalize strokeWidth attribute on rewritten usages (e.g. 1.75)')
    .action(
      action(
        async (
          from: string,
          to: string,
          opts: {
            fromLibrary?: IconLibrary
            toLibrary?: IconLibrary
            toPackage?: string
            size?: string
            strokeWidth?: string
          },
        ) => {
          const cwd = process.cwd()
          const loaded = findSchema(cwd) ? await loadSchema(cwd) : null
          const root = loaded?.root ?? cwd
          const files = await collectProjectSourceFiles(root, loaded?.schema)
          const rule: IconSwapRule = {
            from,
            to,
            ...(opts.fromLibrary ? { fromLibrary: opts.fromLibrary } : {}),
            ...(opts.toLibrary ? { toLibrary: opts.toLibrary } : {}),
            ...(opts.toPackage ? { toPackage: opts.toPackage } : {}),
            ...(opts.size ? { size: opts.size } : {}),
            ...(opts.strokeWidth ? { strokeWidth: opts.strokeWidth } : {}),
          }
          const plan = planIconReplacements(files, [rule])
          const planning = isPlanMode()

          for (const patch of plan.files) {
            await stageWrite(join(root, patch.path), patch.after)
          }

          ui.json({
            ok: true,
            dryRun: planning,
            totalReplacements: plan.totalReplacements,
            files: plan.files.map((p) => ({ path: p.path, replacements: p.replacements })),
          })

          if (plan.files.length === 0) {
            ui.info(`No occurrences of "${from}" needed replacement.`)
            return
          }
          for (const p of plan.files) {
            ui.info(`${planning ? 'would update' : 'updated'} ${p.path} (${p.replacements})`)
          }
          ui.success(`${planning ? 'Planned' : 'Applied'} ${plan.totalReplacements} replacement(s) across ${plan.files.length} file(s).`)
        },
      ),
    )

  cmd
    .command('apply <planFile>')
    .description('apply a JSON icon replacement plan exported from the Web Workspace Contact Sheet')
    .action(
      action(async (planFile: string) => {
        const cwd = process.cwd()
        const loaded = findSchema(cwd) ? await loadSchema(cwd) : null
        const root = loaded?.root ?? cwd
        let raw: string
        try {
          raw = await readFile(resolve(cwd, planFile), 'utf8')
        } catch {
          throw new CliError(`Could not read swap plan file: ${planFile}`, { code: 'E_USAGE', exitCode: ExitCode.USAGE })
        }

        let parsed: { swaps?: IconSwapRule[] } | IconSwapRule[]
        try {
          parsed = JSON.parse(raw) as { swaps?: IconSwapRule[] } | IconSwapRule[]
        } catch {
          throw new CliError(`Invalid JSON in ${planFile}.`, { code: 'E_USAGE', exitCode: ExitCode.USAGE })
        }
        const swaps = Array.isArray(parsed) ? parsed : parsed.swaps ?? []
        if (swaps.length === 0) {
          ui.json({ ok: true, totalReplacements: 0, files: [] })
          ui.info('Plan contains no icon swaps.')
          return
        }

        const files = await collectProjectSourceFiles(root, loaded?.schema)
        const plan = planIconReplacements(files, swaps)
        const planning = isPlanMode()
        for (const patch of plan.files) {
          await stageWrite(join(root, patch.path), patch.after)
        }

        ui.json({
          ok: true,
          dryRun: planning,
          totalReplacements: plan.totalReplacements,
          files: plan.files.map((p) => ({ path: p.path, replacements: p.replacements })),
        })
        ui.success(`${planning ? 'Planned' : 'Applied'} ${plan.totalReplacements} swap(s) across ${plan.files.length} file(s).`)
      }),
    )
}
