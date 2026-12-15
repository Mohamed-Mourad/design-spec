import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtemp, rm, mkdir, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { defaultSchema, diffFigmaComponent, type FigmaComponentSnapshot } from '@design-spec/compiler'

const BIN = join(import.meta.dirname, '..', 'dist', 'index.js')

function runCli(args: string[], cwd: string, env: Record<string, string> = {}) {
  return new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
    const child = spawn(process.execPath, [BIN, ...args], {
      cwd,
      env: { ...process.env, NO_COLOR: '1', ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (c) => (stdout += String(c)))
    child.stderr.on('data', (c) => (stderr += String(c)))
    child.on('close', (code) => resolve({ code: code ?? 1, stdout, stderr }))
  })
}

describe('CLI icons, map, impact, and figma-sync', () => {
  let dir: string

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ds-cli-p17-'))
    await writeFile(join(dir, 'design-spec.schema.json'), JSON.stringify(defaultSchema, null, 2) + '\n', 'utf8')
    await mkdir(join(dir, 'src', 'ui'), { recursive: true })
    await mkdir(join(dir, 'src', 'pages'), { recursive: true })
    await writeFile(
      join(dir, 'src', 'ui', 'Button.tsx'),
      `import { Trash } from 'lucide-react'\nexport function Button() { return <button><Trash size={14} /></button> }\n`,
      'utf8',
    )
    await writeFile(
      join(dir, 'src', 'pages', 'Home.tsx'),
      `import { Button } from '../ui/Button'\nimport { BellIcon } from '@heroicons/react/24/outline'\nexport const Home = () => <div><Button variant="ghost" /><BellIcon /></div>\n`,
      'utf8',
    )
  })

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('scans icons and deterministically replaces them via `icons` and `icons replace`', async () => {
    const scanRes = await runCli(['icons', '--json'], dir)
    expect(scanRes.code).toBe(0)
    const inv = JSON.parse(scanRes.stdout)
    expect(inv.ok).toBe(true)
    expect(inv.uniqueIcons).toBe(2)
    expect(inv.issues.some((i: { kind: string }) => i.kind === 'mixed-library')).toBe(true)

    const repRes = await runCli(['icons', 'replace', 'Trash', 'Trash2', '--size', '16', '--json'], dir)
    expect(repRes.code).toBe(0)
    const rep = JSON.parse(repRes.stdout)
    expect(rep.totalReplacements).toBeGreaterThanOrEqual(2)
    const updated = await readFile(join(dir, 'src', 'ui', 'Button.tsx'), 'utf8')
    expect(updated).toContain(`import { Trash2 } from 'lucide-react'`)
    expect(updated).toContain('<Trash2 size={16} />')
  })

  it('auto-discovers component codeRefs with `map --write` and inspects usages with `impact Button`', async () => {
    const mapRes = await runCli(['map', '--write', '--json'], dir)
    expect(mapRes.code).toBe(0)
    const mapped = JSON.parse(mapRes.stdout)
    expect(mapped.components.Button[0].path).toBe('src/ui/Button.tsx')
    const mapFile = JSON.parse(await readFile(join(dir, 'design-spec.map.json'), 'utf8'))
    expect(mapFile.components.Button[0].path).toBe('src/ui/Button.tsx')

    const impRes = await runCli(['impact', 'Button', '--json'], dir)
    expect(impRes.code).toBe(0)
    const imp = JSON.parse(impRes.stdout)
    expect(imp.component).toBe('Button')
    expect(imp.usages).toHaveLength(1)
    expect(imp.usages[0].file).toBe('src/pages/Home.tsx')
  })

  it('pulls and applies a pending Figma component batch over API key via `figma-sync --apply`', async () => {
    const prev: FigmaComponentSnapshot = {
      version: 1,
      fileKey: 'AbCdEf123456',
      nodeId: '10:42',
      name: 'Button',
      blueprintName: 'Button',
      properties: {
        variant: { name: 'variant', type: 'VARIANT', values: ['primary', 'secondary', 'ghost'], defaultValue: 'primary' },
      },
      variants: { base: { rounded: { value: '{rounded.md}', bindingState: 'bound-variable' } } },
      anatomy: [{ slot: 'root', kind: 'frame' }],
      nestedComponents: [],
      icons: [],
    }
    const next: FigmaComponentSnapshot = {
      ...prev,
      properties: {
        variant: { name: 'variant', type: 'VARIANT', values: ['primary', 'secondary'], defaultValue: 'primary' },
      },
      variants: { base: { rounded: { value: '{rounded.xl}', bindingState: 'bound-variable' } } },
    }
    const report = diffFigmaComponent(prev, next, defaultSchema)
    let patchedStatus = ''

    const server = createServer((req, res) => {
      if (req.method === 'GET' && req.url?.startsWith('/api/v1/figma/component-batches')) {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(
          JSON.stringify({
            data: [
              {
                id: 'batch-1111-2222',
                file_key: 'AbCdEf123456',
                file_name: 'Acme UI',
                schema_name: 'My Design System',
                status: 'pending',
                reports: [report],
                summary: { changed_count: 1, tier_a: 1, tier_b: 1, tier_c: 0, breaking: true, components: ['Button'] },
                created_at: '2026-12-15T00:00:00Z',
              },
            ],
          }),
        )
        return
      }
      if (req.method === 'PATCH' && req.url === '/api/v1/figma/component-batches/batch-1111-2222') {
        let body = ''
        req.on('data', (c) => (body += String(c)))
        req.on('end', () => {
          patchedStatus = JSON.parse(body).status
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ id: 'batch-1111-2222', status: patchedStatus }))
        })
        return
      }
      res.writeHead(404).end()
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    const addr = server.address() as { port: number }
    const fakeKey = 'ds_test_' + 'a'.repeat(40)

    try {
      const syncRes = await runCli(['figma-sync', '--apply', '--json'], dir, {
        DESIGN_SPEC_API_KEY: fakeKey,
        DESIGN_SPEC_API_URL: `http://127.0.0.1:${addr.port}`,
      })
      expect(syncRes.code).toBe(0)
      expect(syncRes.stdout).not.toContain(fakeKey)
      const parsed = JSON.parse(syncRes.stdout)
      expect(parsed.applied).toBe(true)
      expect(parsed.impact.breaking).toBe(true)
      expect(parsed.impact.summary.breakingCallSites).toBe(1)
      expect(patchedStatus).toBe('applied')

      const schemaAfter = JSON.parse(await readFile(join(dir, 'design-spec.schema.json'), 'utf8'))
      expect(schemaAfter.componentBlueprints.Button.tokens.base.rounded).toBe('{rounded.xl}')
    } finally {
      server.close()
    }
  })
})
