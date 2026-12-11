// mcp.test.ts — the semantic firewall: each resolver returns ONLY its slice and
// leaks nothing about other components or unrelated token groups.

import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { defaultSchema } from './defaultSchema.js'
import { get_component_tokens, get_layout_system, get_semantic_colors } from './mcp/route.js'
import { minimalSchema } from './fixtures/minimal.fixture.js'

const schema = defaultSchema
const componentNames = Object.keys(schema.componentBlueprints)

describe('get_component_tokens — slice isolation', () => {
  it('returns the requested component and never names another', () => {
    fc.assert(
      fc.property(fc.constantFrom(...componentNames), (name) => {
        const slice = get_component_tokens(schema, name)!
        expect(slice.component).toBe(name)
        const json = JSON.stringify(slice)
        for (const other of componentNames) {
          if (other !== name) expect(json).not.toContain(`"${other}"`)
        }
      }),
    )
  })

  it('resolves token refs to concrete values (no {ref} leaks through)', () => {
    const slice = get_component_tokens(schema, 'Button')!
    expect(slice.tokens.base.backgroundColor).toBe('#3B6EF5')
    expect(JSON.stringify(slice)).not.toMatch(/"\{[^}]+\}"/)
  })

  it('matches case-insensitively with no caveat (button → Button)', () => {
    for (const q of ['button', 'BUTTON', 'Button']) {
      const slice = get_component_tokens(schema, q)!
      expect(slice.component).toBe('Button')
      expect(slice.note).toBeUndefined()
    }
  })

  it('falls back to the closest-spelled component and flags it as inexact', () => {
    const slice = get_component_tokens(schema, 'buton')! // typo
    expect(slice.component).toBe('Button')
    expect(slice.note).toBeDefined()
    expect(slice.note).toContain('buton')
    expect(slice.note).toContain('Button')
  })

  it('still resolves real tokens on a fuzzy match', () => {
    expect(get_component_tokens(schema, 'input')!.component).toBe('Input')
  })

  it('returns null when nothing is close', () => {
    expect(get_component_tokens(schema, 'Nope')).toBeNull()
    expect(get_component_tokens(schema, 'xyzzy-widget')).toBeNull() // no shared first letter
    expect(get_component_tokens(schema, 'bowl')).toBeNull() // shares "b" but too far from "Button"
    expect(get_component_tokens(schema, '')).toBeNull()
  })

  it('a fuzzy note names only the requested and matched component, nothing else', () => {
    const slice = get_component_tokens(schema, 'inpyt')! // → Input
    expect(slice.note).not.toContain('Button')
  })
})

describe('get_layout_system — slice isolation', () => {
  it('exposes grid/spacing/breakpoints and no component or color palette', () => {
    const layout = get_layout_system(schema)
    const json = JSON.stringify(layout)
    expect(layout.grid.columns).toBe(12)
    for (const name of componentNames) expect(json).not.toContain(`"${name}"`)
    // no raw color hex bleeds into the layout slice
    expect(json).not.toMatch(/#[0-9a-fA-F]{6}/)
  })
})

describe('get_semantic_colors — role-only slice', () => {
  it('returns semantic roles and drops numeric scale steps', () => {
    const scaled = {
      ...schema,
      colors: { ...schema.colors, 'primary-60': '#5C8BFF', 'primary-70': '#2A55D4' },
    }
    const roles = get_semantic_colors(scaled)
    expect(roles.primary).toBe('#3B6EF5')
    expect(roles['primary-60']).toBeUndefined()
    expect(roles['primary-70']).toBeUndefined()
  })
})

describe('get_component_tokens — Tier 2 names and aliases', () => {
  it.each([
    ['header', 'Navbar'],
    ['Nav Bar', 'Navbar'],
    ['side nav', 'Sidebar'],
    ['sheet', 'Drawer'],
    ['bottom-sheet', 'Drawer'],
    ['progress bar', 'Progress'],
    ['breadcrumb', 'Breadcrumbs'],
    ['pager', 'Pagination'],
    ['data table', 'Table'],
    ['empty state', 'EmptyState'],
    ['error_state', 'ErrorState'],
    ['404', 'ErrorState'],
    ['tab', 'Tabs'],
    ['collapse', 'Accordion'],
    ['Switch', 'Toggle'],
    ['toggle-switch', 'Toggle'],
    ['Loader', 'Spinner'],
    ['loading spinner', 'Spinner'],
    ['Snackbar', 'Toast'],
    ['Dialog', 'Modal'],
    ['confirm dialog', 'Modal'],
    ['separator', 'Divider'],
    ['hr', 'Divider'],
    ['shimmer', 'Skeleton'],
  ])('%s → %s, exact (no note)', (query, component) => {
    const slice = get_component_tokens(defaultSchema, query)!
    expect(slice.component).toBe(component)
    expect(slice.note).toBeUndefined()
  })

  it('returns the compound-part sub-groups resolved', () => {
    const slice = get_component_tokens(defaultSchema, 'tabs')!
    expect(slice.tokens.indicator.backgroundColor).toBe('#3B6EF5')
    expect(JSON.stringify(slice)).not.toMatch(/"\{[^}]+\}"/)
  })

  it('an alias never resolves to a component the schema lacks', () => {
    // The minimal fixture has only Button + Input.
    expect(get_component_tokens(minimalSchema, 'sheet')).toBeNull()
  })
})
