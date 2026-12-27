import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, Monitor, Palette } from 'lucide-react'
import {
  BrandMark, Button, CanvasArtwork, PaletteTile, PointerLight, SegmentedControl,
  modes, presets, usePaletteTransition, type Appearance, type Mode,
} from './canvas.js'

type Preference = Appearance & { system?: boolean }
const initial: Preference = { accent: 'ocean', mode: 'dark', scheme: 'default' }
const media = '(prefers-color-scheme: dark)'
declare const marketHost: string | null
declare const marketFrame: Element | null
declare function marketSystemMode(): Mode

export function useMarketTheme() {
  const [theme, setTheme] = useState(initial)
  const [hosted, setHosted] = useState(false)
  useLayoutEffect(() => {
    const { accent, mode, system } = document.documentElement.dataset
    setTheme({ ...initial, accent: accent || initial.accent, mode: mode === 'light' ? 'light' : 'dark',
      system: system !== undefined })
    if (!marketHost) return
    setHosted(true)
    function receive(event: MessageEvent) {
      if (event.source !== parent || event.origin !== marketHost || event.data?.type !== 'aurabot:host') return
      const match = /^(ocean|mono|ink|coffee)\/(light|dark)$/.exec(event.data.theme)
      if (!match) return
      const [, accent, mode] = match
      const root = document.documentElement
      root.dataset.accent = accent
      root.dataset.mode = mode
      root.dataset.scheme = 'default-' + mode
      setTheme({ ...initial, accent: accent!, mode: mode === 'light' ? 'light' : 'dark' })
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [])
  const { picker, apply } = usePaletteTransition(theme, (next: Preference) => {
    const root = document.documentElement
    root.dataset.accent = next.accent
    root.dataset.mode = next.mode
    root.dataset.scheme = 'default-' + next.mode
    root.toggleAttribute('data-system', !!next.system)
    setTheme(next)
    try {
      localStorage.setItem('aurabot.market.theme', next.accent + '/' + (next.system ? 'system' : next.mode))
    } catch {}
  })
  useEffect(() => {
    if (!theme.system) return
    const query = matchMedia(media)
    const update = () => {
      const mode = marketSystemMode()
      if (mode !== theme.mode) apply({ mode })
    }
    const observer = marketFrame ? new MutationObserver(update) : null
    if (marketFrame) observer?.observe(marketFrame, { attributes: true, attributeFilter: ['style'] })
    update()
    query.addEventListener('change', update)
    return () => {
      observer?.disconnect()
      query.removeEventListener('change', update)
    }
  }, [apply, theme.mode, theme.system])
  return { theme, picker, apply, hosted }
}

export function MarketMark({ theme }: { theme: Preference }) {
  return (
    <span className="market-mark">
      <BrandMark key={theme === initial ? 'initial' : 'live'} brand={{ icon: theme.accent, dark: theme.mode === 'dark' }} />
    </span>
  )
}

export function Artwork({ theme }: { theme: Preference }) {
  return (
    <>
      <div className="window-light" aria-hidden="true">
        <CanvasArtwork accent={theme.accent} dark={theme.mode === 'dark'} />
      </div>
      <PointerLight />
    </>
  )
}

export function ThemeSwitch({ theme, picker, apply }: ReturnType<typeof useMarketTheme>) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const name = presets.find(p => p.accent === theme.accent)?.name
  useEffect(() => {
    if (!open) return
    function outside(event: Event) {
      if (!picker.current?.contains(event.target as Node)) setOpen(false)
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      setOpen(false)
      trigger.current?.focus()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open, picker])
  const mode = (value: string) => {
    const next: Preference = { ...theme, system: value === 'system',
      mode: value === 'system' ? marketSystemMode() : value === 'light' ? 'light' : 'dark' }
    apply(next)
  }
  return (
    <div className="theme-picker" ref={picker}>
      <Button variant="plain" buttonRef={trigger} className="theme" aria-label="主题配色"
        aria-expanded={open} aria-controls="palette" onClick={() => setOpen(!open)}>
        <Palette size={17} /><span>{name}</span><ChevronDown size={15} />
      </Button>
      <div className="canvas-appearance" id="palette" inert={!open} aria-hidden={!open}>
        <div className="palette-heading">
          <strong>主题配色</strong>
          <Button variant="plain" aria-pressed={!!theme.system} onClick={() => mode(theme.system ? theme.mode : 'system')}>
            <Monitor size={15} />跟随系统
          </Button>
        </div>
        <div className="window-samples">
          {presets.map(p => <PaletteTile {...p} key={p.accent} scheme="default" visibleMode={theme.mode}
            selected={theme.accent === p.accent} apply={apply} />)}
        </div>
        <SegmentedControl aria-label="主题模式" fullWidth options={modes}
          value={theme.mode} onChange={mode} />
      </div>
    </div>
  )
}
