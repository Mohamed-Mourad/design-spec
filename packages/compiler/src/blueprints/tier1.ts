// blueprints/tier1.ts — Tier 1 ("MVP core") component blueprints.
//
// Plain data on the shared `ComponentBlueprint` contract. Each carries base
// style tokens (referenced via {token} so edits cascade) plus, where it matters,
// mobile-first responsive overrides. They drive SKILL.md, the code stubs, and
// the live showcase, and are the seventeen entries of `defaultSchema`'s
// Tier 1 `componentBlueprints` (Tier 2 follows, see `tier2.ts`).

import type { ComponentBlueprint } from '../types/schema.js'

export const tier1Blueprints: Record<string, ComponentBlueprint> = {
  Button: {
    name: 'Button',
    description: 'Primary action trigger. The most-referenced component in any UI.',
    category: 'action',
    variants: ['primary', 'secondary', 'ghost', 'destructive'],
    sizes: ['sm', 'md', 'lg'],
    states: ['default', 'hover', 'active', 'disabled', 'loading'],
    anatomy: ['root', 'label', 'icon', 'spinner'],
    props: {
      variant: { type: 'enum', values: ['primary', 'secondary', 'ghost', 'destructive'], default: 'primary' },
      size: { type: 'enum', values: ['sm', 'md', 'lg'], default: 'md' },
      disabled: { type: 'boolean', default: false },
      loading: { type: 'boolean', default: false },
      label: { type: 'string', required: true, description: 'Button text' },
    },
    tokens: {
      base: {
        backgroundColor: '{colors.primary}',
        textColor: '{colors.on-primary}',
        typography: '{typography.label-lg}',
        rounded: '{rounded.md}',
        paddingX: '{spacing.md}',
        paddingY: '{spacing.sm}',
      },
      secondary: {
        backgroundColor: '{colors.surface-raised}',
        textColor: '{colors.on-surface}',
        borderColor: '{colors.surface-border}',
        borderWidth: '1px',
      },
      ghost: {
        textColor: '{colors.on-surface-muted}',
      },
      destructive: {
        backgroundColor: '{colors.status-error}',
        textColor: '{colors.on-primary}',
      },
    },
    examples: [
      { label: 'Primary', props: { variant: 'primary', label: 'Save changes' } },
      { label: 'Loading', props: { variant: 'primary', loading: true, label: 'Saving…' } },
    ],
    dosDonts: {
      dos: ['Use one primary button per view', 'Lead with a verb in the label'],
      donts: ["Don't use a raw hex for the background — reference {colors.primary}"],
    },
  },

  Input: {
    name: 'Input',
    description: 'Single-line text field with label, helper text, and error message.',
    category: 'form',
    variants: ['default'],
    sizes: ['md'],
    states: ['default', 'focus', 'error', 'disabled'],
    anatomy: ['root', 'label', 'field', 'helper', 'error'],
    props: {
      type: { type: 'enum', values: ['text', 'password', 'search'], default: 'text' },
      placeholder: { type: 'string' },
      disabled: { type: 'boolean', default: false },
      error: { type: 'string', description: 'Error message; renders the error state' },
    },
    tokens: {
      base: {
        backgroundColor: '{colors.surface-sunken}',
        textColor: '{colors.on-surface}',
        borderColor: '{colors.surface-border}',
        borderWidth: '1px',
        rounded: '{rounded.md}',
        padding: '{spacing.sm}',
        typography: '{typography.body-md}',
      },
    },
    examples: [{ label: 'Default', props: { type: 'text', placeholder: 'you@example.com' } }],
  },

  Card: {
    name: 'Card',
    description: 'Elevated container for grouped content. Padding grows on larger viewports.',
    category: 'layout',
    variants: ['default', 'interactive', 'outlined'],
    sizes: [],
    states: ['default', 'hover'],
    anatomy: ['root', 'header', 'body', 'footer'],
    props: {
      variant: { type: 'enum', values: ['default', 'interactive', 'outlined'], default: 'default' },
    },
    tokens: {
      base: {
        backgroundColor: '{colors.surface-raised}',
        rounded: '{rounded.lg}',
        padding: '{spacing.md}',
        shadow: '{shadows.sm}',
        borderColor: '{colors.surface-border-subtle}',
        borderWidth: '1px',
        responsive: {
          md: { padding: '{spacing.lg}' },
          lg: { padding: '{spacing.xl}' },
        },
      },
    },
    examples: [{ label: 'Default', props: { variant: 'default' } }],
  },

  Badge: {
    name: 'Badge',
    description: 'Compact status or category label.',
    category: 'data',
    variants: ['neutral', 'success', 'warning', 'error', 'info'],
    sizes: ['sm', 'md'],
    states: ['default'],
    anatomy: ['root', 'label'],
    props: {
      variant: { type: 'enum', values: ['neutral', 'success', 'warning', 'error', 'info'], default: 'neutral' },
    },
    tokens: {
      base: {
        backgroundColor: '{colors.surface-overlay}',
        textColor: '{colors.on-surface-muted}',
        rounded: '{rounded.full}',
        paddingX: '{spacing.sm}',
        paddingY: '{spacing.xs}',
        typography: '{typography.label-sm}',
      },
      success: { backgroundColor: '{colors.status-success}', textColor: '{colors.on-primary}' },
      warning: { backgroundColor: '{colors.status-warning}', textColor: '{colors.on-primary}' },
      error: { backgroundColor: '{colors.status-error}', textColor: '{colors.on-primary}' },
      info: { backgroundColor: '{colors.status-info}', textColor: '{colors.on-primary}' },
    },
    examples: [{ label: 'Success', props: { variant: 'success' } }],
  },

  Alert: {
    name: 'Alert',
    description: 'Inline contextual feedback banner. Color, border, and icon follow the status.',
    category: 'feedback',
    variants: ['info', 'success', 'warning', 'error'],
    sizes: [],
    states: ['default'],
    anatomy: ['root', 'icon', 'title', 'description', 'close'],
    props: {
      variant: { type: 'enum', values: ['info', 'success', 'warning', 'error'], default: 'info' },
      iconPlacement: {
        type: 'enum',
        values: ['leading', 'trailing', 'none'],
        default: 'leading',
        description: 'Where the status icon sits',
      },
      content: {
        type: 'enum',
        values: ['title-message', 'message'],
        default: 'title-message',
        description: 'Title + message, or message only',
      },
      dismissible: { type: 'boolean', default: false },
    },
    tokens: {
      base: {
        backgroundColor: '{colors.surface-raised}',
        textColor: '{colors.on-surface}',
        borderColor: '{colors.surface-border}',
        borderWidth: '1px',
        rounded: '{rounded.md}',
        padding: '{spacing.md}',
        typography: '{typography.body-md}',
      },
      info: { backgroundColor: '{colors.status-info-surface}', borderColor: '{colors.status-info}' },
      success: { backgroundColor: '{colors.status-success-surface}', borderColor: '{colors.status-success}' },
      warning: { backgroundColor: '{colors.status-warning-surface}', borderColor: '{colors.status-warning}' },
      error: { backgroundColor: '{colors.status-error-surface}', borderColor: '{colors.status-error}' },
      // Icon config: size + vertical alignment (title | center | above).
      icon: { size: '16px', align: 'title' },
    },
    examples: [
      { label: 'Info (title + message)', props: { variant: 'info', iconPlacement: 'leading', content: 'title-message' } },
      { label: 'Error (message only)', props: { variant: 'error', content: 'message' } },
    ],
  },

  Checkbox: {
    name: 'Checkbox',
    description: 'Binary or indeterminate selection control with optional label.',
    category: 'form',
    variants: ['default'],
    sizes: ['md'],
    states: ['unchecked', 'checked', 'indeterminate', 'disabled'],
    anatomy: ['root', 'box', 'check', 'label'],
    props: {
      checked: { type: 'boolean', default: false },
      indeterminate: { type: 'boolean', default: false },
      label: { type: 'string' },
    },
    tokens: {
      base: {
        backgroundColor: '{colors.surface-sunken}',
        borderColor: '{colors.surface-border}',
        borderWidth: '1px',
        rounded: '{rounded.sm}',
        size: '18px',
      },
      checked: { backgroundColor: '{colors.primary}', borderColor: '{colors.primary}' },
    },
    examples: [{ label: 'Checked', props: { checked: true, label: 'Subscribe' } }],
  },

  Tooltip: {
    name: 'Tooltip',
    description: 'Small floating label revealed on hover or focus.',
    category: 'feedback',
    variants: ['default'],
    sizes: [],
    states: ['default'],
    anatomy: ['root', 'arrow', 'label'],
    props: {
      placement: { type: 'enum', values: ['top', 'right', 'bottom', 'left'], default: 'top' },
      label: { type: 'string', required: true },
    },
    tokens: {
      base: {
        backgroundColor: '{colors.surface-overlay}',
        textColor: '{colors.on-surface}',
        rounded: '{rounded.sm}',
        padding: '{spacing.sm}',
        shadow: '{shadows.lg}',
        typography: '{typography.label-md}',
      },
    },
    examples: [{ label: 'Top', props: { placement: 'top', label: 'Copy to clipboard' } }],
  },

  Dropdown: {
    name: 'Dropdown',
    description: 'Select trigger that opens a list of options.',
    category: 'form',
    variants: ['default'],
    sizes: ['sm', 'md', 'lg'],
    states: ['default', 'open', 'disabled'],
    anatomy: ['trigger', 'value', 'icon', 'menu', 'option'],
    props: {
      placeholder: { type: 'string', default: 'Select option' },
      searchable: { type: 'boolean', default: false },
      disabled: { type: 'boolean', default: false },
    },
    tokens: {
      base: {
        backgroundColor: '{colors.surface-sunken}',
        textColor: '{colors.on-surface}',
        borderColor: '{colors.surface-border}',
        borderWidth: '1px',
        rounded: '{rounded.md}',
        paddingX: '{spacing.sm}',
        paddingY: '{spacing.sm}',
        typography: '{typography.body-md}',
      },
    },
    examples: [{ label: 'Default', props: { placeholder: 'Choose a framework' } }],
  },

  Radio: {
    name: 'Radio',
    description: 'Single-choice control within a group.',
    category: 'form',
    variants: ['default'],
    sizes: ['md'],
    states: ['unchecked', 'checked', 'disabled'],
    anatomy: ['root', 'control', 'dot', 'label'],
    props: {
      checked: { type: 'boolean', default: false },
      label: { type: 'string' },
      name: { type: 'string', description: 'Group name' },
    },
    tokens: {
      base: {
        backgroundColor: '{colors.surface-sunken}',
        borderColor: '{colors.surface-border}',
        borderWidth: '1px',
        rounded: '{rounded.full}',
        size: '18px',
      },
      checked: { backgroundColor: '{colors.primary}', borderColor: '{colors.primary}' },
    },
    examples: [{ label: 'Selected', props: { checked: true, label: 'Option A' } }],
  },

  Textarea: {
    name: 'Textarea',
    description: 'Multi-line text field with label, helper text, error state, and optional auto-resize.',
    category: 'form',
    variants: ['default', 'auto-resize'],
    sizes: ['md'],
    states: ['default', 'focus', 'error', 'disabled'],
    anatomy: ['root', 'label', 'field', 'helper', 'error'],
    props: {
      variant: { type: 'enum', values: ['default', 'auto-resize'], default: 'default' },
      placeholder: { type: 'string' },
      rows: { type: 'number', default: 4, description: 'Initial visible line count' },
      disabled: { type: 'boolean', default: false },
      error: { type: 'string', description: 'Error message; renders the error state' },
    },
    tokens: {
      base: {
        backgroundColor: '{colors.surface-sunken}',
        textColor: '{colors.on-surface}',
        borderColor: '{colors.surface-border}',
        borderWidth: '1px',
        rounded: '{rounded.md}',
        padding: '{spacing.sm}',
        typography: '{typography.body-md}',
      },
      'auto-resize': {
        padding: '{spacing.md}',
      },
      focus: { borderColor: '{colors.interactive-focus-ring}' },
      error: { borderColor: '{colors.status-error}' },
    },
    examples: [
      { label: 'Default', props: { variant: 'default', placeholder: 'Add release notes…', rows: 4 } },
      { label: 'Auto-resize', props: { variant: 'auto-resize', placeholder: 'Grows with content…' } },
    ],
    dosDonts: {
      dos: ['Pair every textarea with a visible label and accessible error description'],
      donts: ["Don't use a textarea when a single-line Input is sufficient"],
    },
  },

  Toggle: {
    name: 'Toggle',
    description: 'Binary on/off switch for immediate setting changes, with optional label.',
    category: 'form',
    variants: ['default'],
    sizes: ['sm', 'md'],
    states: ['off', 'on', 'disabled'],
    anatomy: ['root', 'track', 'thumb', 'label'],
    props: {
      checked: { type: 'boolean', default: false },
      label: { type: 'string' },
      disabled: { type: 'boolean', default: false },
    },
    tokens: {
      base: {
        backgroundColor: '{colors.surface-overlay}',
        borderColor: '{colors.surface-border}',
        borderWidth: '1px',
        rounded: '{rounded.full}',
        width: '40px',
        height: '22px',
      },
      checked: {
        backgroundColor: '{colors.primary}',
        borderColor: '{colors.primary}',
      },
      thumb: {
        backgroundColor: '{colors.on-primary}',
        rounded: '{rounded.full}',
        shadow: '{shadows.xs}',
        size: '18px',
      },
    },
    examples: [
      { label: 'On', props: { checked: true, label: 'Auto-sync tokens' } },
      { label: 'Off', props: { checked: false, label: 'Reduced motion' } },
    ],
    dosDonts: {
      dos: ['Use role="switch" with aria-checked reflecting the current state', 'Apply toggle changes immediately without requiring a Save button'],
      donts: ["Don't use a toggle inside a form that requires submission — use Checkbox instead"],
    },
  },

  Avatar: {
    name: 'Avatar',
    description: 'User or entity identity badge supporting image, initials fallback, and overlapping group stack.',
    category: 'data',
    variants: ['image', 'initials', 'group'],
    sizes: ['sm', 'md', 'lg'],
    states: ['default'],
    anatomy: ['root', 'image', 'fallback', 'status'],
    props: {
      variant: { type: 'enum', values: ['image', 'initials', 'group'], default: 'initials' },
      size: { type: 'enum', values: ['sm', 'md', 'lg'], default: 'md' },
      src: { type: 'string', description: 'Image URL for the image variant' },
      alt: { type: 'string', description: 'Accessible name for the avatar' },
      initials: { type: 'string', description: 'Fallback initials when no image is loaded' },
    },
    tokens: {
      base: {
        backgroundColor: '{colors.surface-overlay}',
        textColor: '{colors.on-surface}',
        borderColor: '{colors.surface-default}',
        borderWidth: '2px',
        rounded: '{rounded.full}',
        typography: '{typography.label-md}',
        size: '40px',
      },
      image: {
        backgroundColor: '{colors.surface-raised}',
      },
      initials: {
        backgroundColor: '{colors.primary}',
        textColor: '{colors.on-primary}',
      },
      group: {
        borderColor: '{colors.surface-default}',
        borderWidth: '2px',
      },
    },
    examples: [
      { label: 'Initials', props: { variant: 'initials', initials: 'DS', size: 'md' } },
      { label: 'Group', props: { variant: 'group', size: 'md' } },
    ],
    dosDonts: {
      dos: ['Always supply meaningful alt text or aria-label for screen readers', 'Render crisp initials fallback if an avatar image fails to load'],
      donts: ["Don't stack more than 4–5 avatars without a +N overflow indicator"],
    },
  },

  Spinner: {
    name: 'Spinner',
    description: 'Indeterminate activity indicator available inline or as a centered surface overlay.',
    category: 'feedback',
    variants: ['default', 'overlay'],
    sizes: ['sm', 'md', 'lg'],
    states: ['spinning'],
    anatomy: ['root', 'track', 'indicator', 'label'],
    props: {
      variant: { type: 'enum', values: ['default', 'overlay'], default: 'default' },
      size: { type: 'enum', values: ['sm', 'md', 'lg'], default: 'md' },
      label: { type: 'string', default: 'Loading', description: 'Accessible status announcement' },
    },
    tokens: {
      base: {
        textColor: '{colors.primary}',
        borderColor: '{colors.surface-border}',
        borderWidth: '2px',
        rounded: '{rounded.full}',
        size: '24px',
      },
      overlay: {
        backgroundColor: '{colors.surface-overlay}',
        padding: '{spacing.lg}',
        rounded: '{rounded.lg}',
      },
      indicator: {
        borderColor: '{colors.primary}',
      },
    },
    examples: [
      { label: 'Inline', props: { variant: 'default', size: 'md', label: 'Loading tokens' } },
      { label: 'Overlay', props: { variant: 'overlay', size: 'lg', label: 'Compiling outputs' } },
    ],
    dosDonts: {
      dos: ['Expose role="status" and a visually hidden or visible label', 'Honor prefers-reduced-motion by slowing or pulsing the indicator'],
      donts: ["Don't use a spinner for page-level content shells — prefer Skeleton"],
    },
  },

  Skeleton: {
    name: 'Skeleton',
    description: 'Low-contrast loading placeholder for text lines, cards, or avatars before data arrives.',
    category: 'feedback',
    variants: ['text', 'card', 'avatar'],
    sizes: [],
    states: ['loading'],
    anatomy: ['root', 'shimmer'],
    props: {
      variant: { type: 'enum', values: ['text', 'card', 'avatar'], default: 'text' },
      lines: { type: 'number', default: 3, description: 'Number of placeholder lines for text variant' },
    },
    tokens: {
      base: {
        backgroundColor: '{colors.surface-overlay}',
        rounded: '{rounded.sm}',
        height: '16px',
      },
      text: {
        rounded: '{rounded.sm}',
        height: '14px',
      },
      card: {
        backgroundColor: '{colors.surface-raised}',
        borderColor: '{colors.surface-border-subtle}',
        borderWidth: '1px',
        rounded: '{rounded.lg}',
        padding: '{spacing.md}',
        height: '120px',
      },
      avatar: {
        rounded: '{rounded.full}',
        size: '40px',
      },
    },
    examples: [
      { label: 'Text', props: { variant: 'text', lines: 3 } },
      { label: 'Card', props: { variant: 'card' } },
      { label: 'Avatar', props: { variant: 'avatar' } },
    ],
    dosDonts: {
      dos: ['Match skeleton proportions to the loaded content to prevent layout shift', 'Mark decorative skeleton blocks with aria-hidden="true" and aria-busy="true" on the container'],
      donts: ["Don't show a blank white canvas while async content is loading"],
    },
  },

  Toast: {
    name: 'Toast',
    description: 'Transient status notification anchored to the viewport edge with optional action and dismiss control.',
    category: 'feedback',
    variants: ['info', 'success', 'warning', 'error'],
    sizes: [],
    states: ['visible', 'dismissed'],
    anatomy: ['root', 'icon', 'title', 'description', 'action', 'close'],
    props: {
      variant: { type: 'enum', values: ['info', 'success', 'warning', 'error'], default: 'info' },
      title: { type: 'string', description: 'Short notification heading' },
      description: { type: 'string', description: 'Supporting message text' },
      actionLabel: { type: 'string', description: 'Optional inline action button label' },
      dismissible: { type: 'boolean', default: true },
    },
    tokens: {
      base: {
        backgroundColor: '{colors.surface-default}',
        textColor: '{colors.on-surface}',
        borderColor: '{colors.surface-border}',
        borderWidth: '1px',
        rounded: '{rounded.lg}',
        paddingX: '{spacing.md}',
        paddingY: '{spacing.sm}',
        shadow: '{shadows.lg}',
        typography: '{typography.body-sm}',
      },
      info: { backgroundColor: '{colors.status-info-surface}', borderColor: '{colors.status-info}' },
      success: { backgroundColor: '{colors.status-success-surface}', borderColor: '{colors.status-success}' },
      warning: { backgroundColor: '{colors.status-warning-surface}', borderColor: '{colors.status-warning}' },
      error: { backgroundColor: '{colors.status-error-surface}', borderColor: '{colors.status-error}' },
    },
    responsive: {
      md: {
        layout: 'Anchors bottom-right at a compact max width; below md spans full viewport width with edge margin.',
        tokens: { paddingX: '{spacing.lg}', paddingY: '{spacing.md}' },
      },
    },
    examples: [
      { label: 'Success', props: { variant: 'success', title: 'Tokens synced', description: 'Pull request #42 updated.', actionLabel: 'View PR' } },
      { label: 'Error', props: { variant: 'error', title: 'Sync failed', description: 'Check your API key and retry.' } },
    ],
    dosDonts: {
      dos: ['Announce polite updates via aria-live="polite" and critical errors via role="alert"', 'Keep toast messages brief and include an undo or retry action when relevant'],
      donts: ["Don't stack more than 3 simultaneous toasts or auto-dismiss errors before the user can read them"],
    },
  },

  Modal: {
    name: 'Modal',
    description: 'Focused dialog overlay that interrupts the workflow for critical decisions or forms.',
    category: 'layout',
    variants: ['default', 'confirm'],
    sizes: ['sm', 'md', 'lg', 'fullscreen'],
    states: ['closed', 'open'],
    anatomy: ['backdrop', 'dialog', 'header', 'title', 'body', 'footer', 'close'],
    props: {
      variant: { type: 'enum', values: ['default', 'confirm'], default: 'default' },
      size: { type: 'enum', values: ['sm', 'md', 'lg', 'fullscreen'], default: 'md' },
      open: { type: 'boolean', default: false },
      title: { type: 'string', description: 'Dialog heading referenced by aria-labelledby' },
      children: { type: 'slot', description: 'Dialog body and footer actions' },
    },
    tokens: {
      base: {
        backgroundColor: '{colors.surface-default}',
        textColor: '{colors.on-surface}',
        borderColor: '{colors.surface-border}',
        borderWidth: '1px',
        rounded: '{rounded.xl}',
        padding: '{spacing.lg}',
        shadow: '{shadows.xl}',
        typography: '{typography.body-md}',
      },
      confirm: {
        borderColor: '{colors.status-error}',
      },
      backdrop: {
        backgroundColor: '{colors.surface-overlay}',
      },
    },
    responsive: {
      md: {
        layout: 'Centered floating dialog with backdrop; below md docks full-width or fullscreen for ergonomic reach.',
        tokens: { padding: '{spacing.xl}' },
      },
    },
    examples: [
      { label: 'Default', props: { variant: 'default', size: 'md', open: true, title: 'Export design tokens' } },
      { label: 'Confirm', props: { variant: 'confirm', size: 'sm', open: true, title: 'Revoke API key?' } },
    ],
    dosDonts: {
      dos: ['Set role="dialog", aria-modal="true", and trap keyboard focus while open', 'Support Escape key dismissal and restore focus to the trigger on close'],
      donts: ["Don't stack nested modals on top of each other"],
    },
  },

  Divider: {
    name: 'Divider',
    description: 'Hairline horizontal or vertical separator with an optional centered label.',
    category: 'layout',
    variants: ['horizontal', 'vertical'],
    sizes: [],
    states: ['default'],
    anatomy: ['root', 'line', 'label'],
    props: {
      variant: { type: 'enum', values: ['horizontal', 'vertical'], default: 'horizontal' },
      label: { type: 'string', description: 'Optional centered text label' },
    },
    tokens: {
      base: {
        backgroundColor: '{colors.surface-border}',
        textColor: '{colors.on-surface-muted}',
        typography: '{typography.label-sm}',
        height: '1px',
      },
      horizontal: {
        height: '1px',
      },
      vertical: {
        width: '1px',
        height: '24px',
      },
    },
    examples: [
      { label: 'Horizontal', props: { variant: 'horizontal' } },
      { label: 'With label', props: { variant: 'horizontal', label: 'OR' } },
      { label: 'Vertical', props: { variant: 'vertical' } },
    ],
    dosDonts: {
      dos: ['Use role="separator" with aria-orientation matching horizontal or vertical'],
      donts: ["Don't overuse dividers where spacing alone already establishes visual grouping"],
    },
  },
}
