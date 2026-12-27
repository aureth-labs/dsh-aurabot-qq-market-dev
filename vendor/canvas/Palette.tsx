import { Button } from './openaffectui/ui/Button.tsx'
const presets = [
  { name: '哦鲸鲸', accent: 'ocean' },
  { name: '阿巴龙', accent: 'mono' },
  { name: '哈基米', accent: 'ink' },
  { name: '小克', accent: 'coffee' },
]
function PalettePreview({ theme, accent, scheme, shown, selected }) {
  const variant = theme?.mode === shown ? theme : theme?.alternate
  const [bg, panel, surface, , ink, , , , tick, tickInk] = variant?.colors.split(' ') ?? []
  return (
    <span className="window-mini" data-preview={accent} data-mode={shown} data-scheme={theme ? scheme : undefined}
      aria-hidden style={variant ? {
        '--tick': tick,
        '--tick-ink': tickInk,
        '--sidebar': 'color-mix(in srgb,' + tick + ' 32%,' + panel + ')',
        color: 'color-mix(in srgb,' + ink + ' 48%, transparent)',
        '--preview': 'linear-gradient(135deg,' + surface + ',color-mix(in srgb,' + tick + ' 18%,' + bg + '))',
      } as React.CSSProperties : undefined}>
      <span className="mini-nav"><i /><i /><i /><i /></span>
      {selected && (
        <svg viewBox="0 0 24 24">
          <path d="m6 12 4 4 8-8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      )}
    </span>
  )
}

const modes = [
  { value: 'light', label: '浅色', ariaLabel: '浅色' },
  { value: 'dark', label: '深色', ariaLabel: '深色' },
]

function PaletteTile({ name, accent, scheme, theme, selected, visibleMode, apply }) {
  const mode = theme && !theme.alternate ? theme.mode : visibleMode
  return (
    <div className="palette-tile" data-palette={accent ?? scheme}>
      <Button variant="plain" type="button" aria-label={name} aria-pressed={selected}
        onClick={() => apply(selected ? null : theme ? { scheme, mode } : { scheme, accent, mode })}>
        <PalettePreview theme={theme} accent={accent} scheme={scheme} shown={mode} selected={selected} />
        {name}
      </Button>
    </div>
  )
}

export { presets, modes, PaletteTile }
