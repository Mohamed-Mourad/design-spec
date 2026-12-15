// commands/impact.ts — cross-surface static code impact report for a component or pending Figma batch.

import type { Command } from 'commander'
import {
  applyComponentDelta,
  computeCrossSurfaceImpact,
  discoverCodeRefs,
  findComponentUsages,
  formatImpactMarkdown,
  resolveComponentKey,
} from '@design-spec/compiler'
import { action } from '../run.js'
import { loadSchema } from '../project.js'
import { collectProjectSourceFiles, readExplicitCodeMap, readSnapshotLockfile } from '../sourceFiles.js'
import { CliError, ExitCode } from '../errors.js'
import * as ui from '../ui.js'

export function registerImpact(program: Command): void {
  program
    .command('impact [component]')
    .description('show cross-surface code impact & call sites for a component or pending Figma diff')
    .option('--markdown', 'output a PR-ready markdown checklist', false)
    .action(
      action(async (component: string | undefined, opts: { markdown?: boolean }) => {
        const { schema, root } = await loadSchema(process.cwd())
        const files = await collectProjectSourceFiles(root, schema)
        const explicit = await readExplicitCodeMap(root)
        const lock = await readSnapshotLockfile(root)

        if (component) {
          const keys = Object.keys(schema.componentBlueprints)
          const match = resolveComponentKey(keys, component)
          if (!match) {
            throw new CliError(`Unknown component blueprint: ${component}`, { code: 'E_USAGE', exitCode: ExitCode.USAGE })
          }
          const name = match.key
          const defs = discoverCodeRefs(files, [name], explicit)[name] ?? []
          const usages = findComponentUsages(files, name)
          const pendingReport = lock?.pendingReports?.find((r) => r.blueprintName === name) ?? null

          ui.json({
            ok: true,
            component: name,
            definitions: defs,
            usages,
            pendingReport,
          })

          ui.success(`${name}: ${defs.length} definition(s), ${usages.length} call site(s) across project files.`)
          for (const d of defs) ui.info(`  def   ${d.path} (${d.stack})`)
          for (const u of usages.slice(0, 25)) ui.info(`  use   ${u.file}:${u.line} (${u.stack}) ${u.snippet}`)
          if (usages.length > 25) ui.info(`  … and ${usages.length - 25} more (use --json)`)
          return
        }

        const reports = lock?.pendingReports ?? []
        if (reports.length === 0) {
          ui.json({ ok: true, changedComponents: [], items: [], summary: { generatedFiles: 0, boundDefinitions: 0, callSites: 0, breakingCallSites: 0 } })
          ui.info('No pending Figma component diffs cached locally. Run `design-spec figma-sync` or pass a component name: `design-spec impact Button`.')
          return
        }

        let nextSchema = schema
        for (const r of reports) {
          if (r.changed) nextSchema = applyComponentDelta(nextSchema, r)
        }
        const impact = computeCrossSurfaceImpact(schema, nextSchema, reports, files, explicit)

        if (opts.markdown) {
          process.stdout.write(formatImpactMarkdown(impact) + '\n')
          return
        }
        ui.json({ ok: true, ...impact })
        ui.success(
          `Impact for ${impact.changedComponents.join(', ')}: ${impact.summary.generatedFiles} generated, ${impact.summary.boundDefinitions} bound def(s), ${impact.summary.callSites} call site(s)${impact.summary.breakingCallSites ? ` (${impact.summary.breakingCallSites} BREAKING)` : ''}.`,
        )
        for (const item of impact.items) {
          const flag = item.breaking ? ' [BREAKING]' : ''
          ui.info(`  [${item.surface}] Tier ${item.tier}${flag} ${item.path} — ${item.summary}`)
        }
      }),
    )
}
