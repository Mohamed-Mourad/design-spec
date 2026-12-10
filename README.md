# Design Spec

**Solve the deterministic part of design to code.**

Design Spec is an open-source, deterministic design-system compiler, local CLI, and MCP semantic firewall. Define your tokens and component blueprints once in `design-spec.schema.json` — compile byte-exact outputs for React, Vue, CSS variables, Tailwind, and Flutter, auto-fix token drift with CIELAB perceptual matching (`ΔE ≤ 2.5`), and serve scoped token slices to AI coding agents over MCP.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![npm](https://img.shields.io/npm/v/@design-spec/cli)](https://www.npmjs.com/package/@design-spec/cli)

---

## Packages in This Repository

| Package | Description | License |
|---|---|---|
| [`@design-spec/compiler`](packages/compiler) | Pure, zero-I/O schema-to-code compilers (`DESIGN.md`, `SKILL.md`, React + Tailwind, React + CSS, Vue + Tailwind, Vue + CSS, Flutter Material 3), concentric nested-radius geometry, CIELAB `ΔE` & spatial drift detection/auto-fix, and MCP semantic slicers. | MIT |
| [`@design-spec/cli`](packages/cli) | Local-first CLI (`init`, `compile`, `lint`, `diff`, `fix`, `watch`, `hook`, `serve` MCP stdio server, `sync`, `push`). Requires Node 22+. | MIT |
| [`design-spec.schema.json`](design-spec.schema.json) | Authoritative JSON Schema (Draft 2020-12) contract for `design-spec.schema.json`. | MIT |

---

## Quick Start

Initialize Design Spec inside any existing Tailwind, CSS, or Flutter repository:

```bash
npx @design-spec/cli init
```

The CLI statically extracts existing tokens (zero code evaluation), writes `design-spec.schema.json`, compiles `DESIGN.md`, `SKILL.md`, theme files, and component stubs, and wires managed agent rules cleanly.

### Everyday Commands

```bash
# Detect and preview deterministic token-drift fixes (CIELAB ΔE ≤ 2.5 + spacing snap)
npx @design-spec/cli fix --dry-run

# Apply fixes locally
npx @design-spec/cli fix

# Start the local stdio MCP semantic firewall for Claude Code, Cursor, Windsurf, or Antigravity
npx @design-spec/cli serve

# Validate schema integrity & check generated files for staleness (CI / pre-commit gate)
npx @design-spec/cli lint

# Sync or push with your Design Spec cloud workspace
DESIGN_SPEC_API_KEY=<your-api-key> npx @design-spec/cli sync
npx @design-spec/cli push
```

---

## Development

Requires Node 22+ (see `.nvmrc`):

```bash
npm install
npm run build
npm run type-check
npm run test
```

See [DEVELOPMENT.md](DEVELOPMENT.md) for workspace topology and local package linking.

---

## License

MIT — see [LICENSE](LICENSE).
