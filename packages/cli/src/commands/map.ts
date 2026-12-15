// commands/map.ts — zero-config component code-binding discovery & design-spec.map.json writer.

import type { Command } from 'commander'
import { join } from 'node:path'
import { discoverCodeRefs } from '@design-spec/compiler'
import { action } from '../run.js'
import { loadSchema } from '../project.js'
import { isPlanMode, stageWrite } from '../plan.js'
import { collectProjectSourceFiles, MAP_FILENAME, readExplicitCodeMap } from '../sourceFiles.js'
import * as ui from '../ui.js'

export function registerMap(program: Command): void {
  program
    .command('map')
    .description('auto-discover React, Vue, and Flutter component files mapped to your design-spec blueprints')
    .option('--write', `write discovered bindings to ${MAP_FILENAME}`, false)
    .action(
      action(async (opts: { write?: boolean }) => {
        const { schema, root } = await loadSchema(process.cwd())
        const files = await collectProjectSourceFiles(root, schema)
        const explicit = await readExplicitCodeMap(root)
        const blueprintNames = Object.keys(schema.componentBlueprints)
        const discovered = discoverCodeRefs(files, blueprintNames, explicit)
        const mappedCount = Object.keys(discovered).length

        if (opts.write) {
          const payload = JSON.stringify({ version: 1, components: discovered }, null, 2) + '\n'
          await stageWrite(join(root, MAP_FILENAME), payload)
        }

        ui.json({
          ok: true,
          mappedComponents: mappedCount,
          totalBlueprints: blueprintNames.length,
          components: discovered,
          wrote: Boolean(opts.write) && !isPlanMode(),
        })

        if (mappedCount === 0) {
          ui.info('No hand-authored component definitions matched yet. Add `// @design-spec-component Button` or use generated stubs.')
          return
        }
        for (const [comp, refs] of Object.entries(discovered).sort(([a], [b]) => a.localeCompare(b))) {
          ui.info(`  ${comp}: ${refs.map((r) => `${r.path} (${r.stack})`).join(', ')}`)
        }
        ui.success(`Mapped ${mappedCount}/${blueprintNames.length} component blueprint(s)${opts.write ? ` → ${MAP_FILENAME}` : ''}.`)
      }),
    )
}
