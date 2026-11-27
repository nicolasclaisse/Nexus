import { createSystem, defaultConfig, defineConfig } from '@chakra-ui/react'

// Keep CSS tokens as the palette source while legacy modules migrate to Chakra.
const cssColor = name => ({ value: `var(--${name})` })
export const system = createSystem(defaultConfig, defineConfig({
  preflight: false,
  globalCss: {
    body: { background: 'qg.bg', color: 'qg.text', fontFamily: 'body' },
  },
  theme: {
    tokens: {
      fonts: { body: { value: 'var(--sans)' }, heading: { value: 'var(--sans)' }, mono: { value: 'var(--mono)' } },
      colors: { qg: {
        bg: cssColor('bg'), surface: cssColor('surface'), panel: cssColor('panel'), line: cssColor('line'),
        text: cssColor('text'), soft: cssColor('text-soft'), faint: cssColor('text-faint'), code: cssColor('code-bg'),
        accent: cssColor('accent'), accentSoft: cssColor('accent-soft'), info: cssColor('info'),
        ok: cssColor('ok'), warn: cssColor('warn'), wait: cssColor('wait'),
      } },
    },
    semanticTokens: { colors: {
      bg: { DEFAULT: cssColor('bg'), panel: cssColor('panel'), muted: cssColor('code-bg'), subtle: cssColor('surface') },
      fg: { DEFAULT: cssColor('text'), muted: cssColor('text-soft'), subtle: cssColor('text-faint') },
      border: { DEFAULT: cssColor('line'), muted: cssColor('line') },
    } },
    recipes: {
      button: {
        base: { fontWeight: '500', borderRadius: 'md', _focusVisible: { outline: '2px solid', outlineColor: 'qg.info', outlineOffset: '2px' } },
        variants: { variant: {
          qg: { bg: 'qg.panel', color: 'qg.text', borderWidth: '1px', borderStyle: 'solid', borderColor: 'qg.line', _hover: { borderColor: 'qg.accent', color: 'qg.accentSoft' } },
          qgPrimary: { bg: 'color-mix(in srgb, var(--accent) 22%, transparent)', color: 'qg.accentSoft', borderWidth: '1px', borderStyle: 'solid', borderColor: 'qg.accent', _hover: { bg: 'color-mix(in srgb, var(--accent) 32%, transparent)' } },
          qgDanger: { bg: 'qg.panel', color: 'qg.text', borderWidth: '1px', borderStyle: 'solid', borderColor: 'qg.line', _hover: { borderColor: 'qg.warn', color: 'qg.warn' } },
        } },
        defaultVariants: { size: 'sm', variant: 'qg' },
      },
      input: { base: { color: 'qg.text', _focusVisible: { borderColor: 'qg.accent', outlineColor: 'qg.info' } }, variants: { variant: { outline: { bg: 'qg.code', borderColor: 'qg.line' } } }, defaultVariants: { size: 'sm', variant: 'outline' } },
    },
  },
}))
