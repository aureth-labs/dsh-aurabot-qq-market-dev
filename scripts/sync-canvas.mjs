import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const repo = process.env.CANVAS_REPO || '../dsh-aurabot-qq-v2'
const revision = process.argv[2] || readFileSync('vendor/canvas/REVISION', 'utf8').trim()
const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' })
const commit = git('rev-parse', '--verify', '--end-of-options', revision + '^{commit}').trim()
const read = path => git('show', commit + ':' + path).replaceAll('\r\n', '\n')
function part(path, start, end) {
  const source = read('client/' + path)
  const i = source.indexOf(start)
  const j = source.indexOf(end, i + 1)
  if (i < 0 || j < 0) throw Error('检查控制台组件边界 ' + path)
  return source.slice(i, j)
}

const files = new Map()
for (const path of [
  'core/ui/BrandMark.tsx', 'core/ui/brand-motion.ts', 'core/ui/button-hints.ts', 'core/ui/page-surfaces.ts',
  'core/ui/Select.tsx', 'core/ui/CanvasArtwork.tsx', 'core/ui/artwork-motion.ts', 'core/ui/interaction.ts',
  'core/ui/PointerLight.tsx', 'core/ui/pointer-light.ts', 'core/ui/panel-motion.ts',
  'tabs/appearance/use-palette-transition.ts',
  'affectui/Button.tsx', 'affectui/SegmentedControl.tsx', 'affectui/EmptyState.tsx',
  'affectui/segments.css', 'affectui/components.css', 'affectui/LICENSE',
  'react-bits/RubberSegment.ts', 'react-bits/AnimatedContent.ts', 'react-bits/SpotlightCard.ts', 'react-bits/LICENSE.md',
  'openaffectui/ui/Button.tsx', 'openaffectui/ui/FieldControl.tsx',
  'openaffectui/ui/Surface.tsx', 'openaffectui/ui/LinkButton.tsx', 'openaffectui/LICENSE',
]) files.set(path, read('client/' + path))
files.set('LICENSE', read('LICENSE'))
files.set('REVISION', commit + '\n')
files.set('appearance.css', read('src/core/config/appearance.css'))
files.set('Palette.tsx', "import { Button } from './openaffectui/ui/Button.tsx'\n" +
  part('tabs/appearance/Panel.tsx', 'const presets =', 'export function Appearance(') +
  'export { presets, modes, PaletteTile }\n')
files.set('core/ui/ControlLayout.tsx', "import React from 'react'\n" +
  part('core/ui/ControlLayout.tsx', 'export const cx =', 'export function useStyle()'))
files.set('Segments.ts', "import React, { useRef } from 'react'\n" +
  "import { stretchSelection } from './react-bits/RubberSegment.ts'\n" +
  part('core/ui/Controls.tsx', 'export function useSegmentTrack', 'export function Seg<T>'))
files.set('CountText.tsx', "import React from 'react'\nimport NumberFlow from '@number-flow/react'\n" +
  part('core/ui/CountText.tsx', 'export const exactCount', 'export function VersionText'))
files.set('market.css', read('client/tabs/system/market.css'))
const dialog = read('client/affectui/dialog.css')
const empty = dialog.indexOf(':where(.ab-root) .ui-est {')
if (empty < 0) throw Error('缺少空状态样式')
const theme = [
  dialog.slice(empty),
  read('client/core/ui/button-hints.css'),
  part('core/ui/brand-mark.css', '.ab-root .ab-brand-mark {', '.ab-root[data-scheme][data-theme-mark]'),
  part('core/ui/canvas-navigation.css', '.ab-root[data-scheme] [data-ui="segments"][data-sliding] {', '.ab-root[data-scheme] .ab-switch:after'),
  part('core/ui/canvas-reveal.css', '.ab-root .window-card {', '.ab-root .window-button {'),
  part('core/ui/base-styles.css', '.ab-sel {position: relative', '.ab-choices {'),
  part('core/ui/console-controls.css', '.ab-root .ab-sel-pop[popover]', '.ab-satori-account {'),
  part('core/ui/panel-motion.css', '.ab-root .ab-hover-track {', '.ab-root [data-dragging] .ab-hover-track'),
  part('core/ui/canvas-theme.css', '.ab-root[data-scheme]', '.ab-root .window-light {'),
  part('core/ui/canvas-reveal.css', 'html[data-ab-palette]', '.ab-root[data-scheme] .ab-content'),
  part('core/ui/visuals.css', '.ab-root > .ab-pointer-layer', '.ab-root .ab-feedback {'),
  part('affectui/canvas.css', '.ab-root {', '.ab-root .ab-pending'),
  part('tabs/appearance/panel.css', '.ab-root .window-samples {', '.ab-root .canvas-effects.window-card'),
]
files.set('theme.css', theme.join('\n'))
for (const [path, text] of files) {
  const target = join('vendor/canvas', path)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, text.trimEnd() + '\n')
}
console.log('Canvas', commit)
