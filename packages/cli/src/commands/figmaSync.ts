// commands/figmaSync.ts — pull pending Figma component sync batches from the backend,
// compute cross-surface impact, apply Tier A/B updates, and write the snapshot lockfile.

import type { Command } from 'commander'
import { join } from 'node:path'
import {
  applyComponentDelta,
  compileAll,
  computeCrossSurfaceImpact,
  formatImpactMarkdown,
  type ComponentChangeReport,
} from '@design-spec/compiler'
import { action } from '../run.js'
import { loadSchema } from '../project.js'
import { isPlanMode, stageWrite } from '../plan.js'
import { resolveCredentials, rememberKey } from '../sync/credentials.js'
import {
  collectProjectSourceFiles,
  readExplicitCodeMap,
  readSnapshotLockfile,
  SNAPSHOT_LOCK_PATH,
  type SnapshotLockfile,
} from '../sourceFiles.js'
import { CliError, ExitCode } from '../errors.js'
import * as ui from '../ui.js'

interface ComponentSyncBatch {
  id: string
  file_key: string
  file_name: string
  schema_name: string
  status: 'pending' | 'applied' | 'pr_opened' | 'dismissed'
  reports: ComponentChangeReport[]
  summary: {
    changed_count: number
    tier_a: number
    tier_b: number
    tier_c: number
    breaking: boolean
    components: string[]
  }
  created_at: string
}

async function fetchJson<T>(url: string, key: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${key}`,
      Accept: 'application/json',
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  })
  if (res.status === 401 || res.status === 403) {
    throw new CliError('API key rejected by Design Spec backend.', {
      code: 'E_AUTH',
      exitCode: ExitCode.AUTH,
      hint: 'Check DESIGN_SPEC_API_KEY or regenerate a key in Settings → Developer.',
    })
  }
  if (!res.ok) {
    throw new CliError(`Backend returned HTTP ${res.status}.`, { code: 'E_REMOTE', exitCode: ExitCode.REMOTE })
  }
  return (await res.json()) as T
}

export function registerFigmaSync(program: Command): void {
  program
    .command('figma-sync')
    .description('pull pending Figma component updates, compute cross-surface impact, and apply Tier A/B changes')
    .option('--key <apiKey>', 'Design Spec API key (ds_live_… or ds_test_…)')
    .option('--file-key <fileKey>', 'filter batches to a specific Figma file key')
    .option('--batch <id>', 'apply a specific batch ID instead of the latest pending batch')
    .option('--apply', 'apply Tier A/B schema updates, recompile outputs, and mark batch applied', false)
    .option('--markdown', 'print a PR-ready markdown impact checklist', false)
    .action(
      action(async (opts: { key?: string; fileKey?: string; batch?: string; apply?: boolean; markdown?: boolean }) => {
        const creds = await resolveCredentials(opts.key)
        await rememberKey(creds)

        const { schema, root, path: schemaPath } = await loadSchema(process.cwd())
        const qs = new URLSearchParams({ status: 'pending', limit: '20' })
        if (opts.fileKey) qs.set('file_key', opts.fileKey)

        const list = await fetchJson<{ data: ComponentSyncBatch[] }>(
          `${creds.apiUrl}/api/v1/figma/component-batches?${qs.toString()}`,
          creds.key,
        )

        const batch = opts.batch
          ? list.data.find((b) => b.id === opts.batch)
          : list.data[0]

        if (!batch) {
          ui.json({ ok: true, pending: 0, batch: null })
          ui.info('No pending Figma component batches found.')
          return
        }

        const reports = batch.reports ?? []
        let nextSchema = schema
        for (const r of reports) {
          if (r.changed) nextSchema = applyComponentDelta(nextSchema, r)
        }

        const files = await collectProjectSourceFiles(root, schema)
        const explicit = await readExplicitCodeMap(root)
        const impact = computeCrossSurfaceImpact(schema, nextSchema, reports, files, explicit)
        const planning = isPlanMode()

        // Cache snapshots + pending reports locally so `design-spec impact` and `serve` MCP can read them offline.
        const prevLock = await readSnapshotLockfile(root)
        const snapshots = { ...(prevLock?.snapshots ?? {}) }
        for (const r of reports) {
          snapshots[r.blueprintName] = r.nextSnapshot
        }
        const nextLock: SnapshotLockfile = {
          version: 1,
          updatedAt: new Date().toISOString(),
          snapshots,
          pendingReports: opts.apply ? [] : reports,
        }
        await stageWrite(join(root, SNAPSHOT_LOCK_PATH), JSON.stringify(nextLock, null, 2) + '\n')

        let compiledCount = 0
        if (opts.apply) {
          await stageWrite(schemaPath, JSON.stringify(nextSchema, null, 2) + '\n')
          const outputs = compileAll(nextSchema)
          for (const out of outputs) {
            await stageWrite(join(root, out.filename), out.content)
          }
          compiledCount = outputs.length

          if (!planning) {
            await fetchJson(
              `${creds.apiUrl}/api/v1/figma/component-batches/${encodeURIComponent(batch.id)}`,
              creds.key,
              { method: 'PATCH', body: JSON.stringify({ status: 'applied' }) },
            )
          }
        }

        if (opts.markdown) {
          process.stdout.write(formatImpactMarkdown(impact) + '\n')
          return
        }

        ui.json({
          ok: true,
          batchId: batch.id,
          fileKey: batch.file_key,
          applied: Boolean(opts.apply) && !planning,
          compiledFiles: compiledCount,
          impact,
        })

        ui.success(
          `${opts.apply ? (planning ? 'Would apply' : 'Applied') : 'Synced'} Figma batch ${batch.id.slice(0, 8)} (${impact.changedComponents.join(', ')}) — ${impact.summary.generatedFiles} generated, ${impact.summary.boundDefinitions} bound def(s), ${impact.summary.callSites} call site(s).`,
        )
        if (impact.breaking) {
          ui.warn(`${impact.summary.breakingCallSites} breaking call site(s) detected — review before merging.`)
        }
      }),
    )
}
