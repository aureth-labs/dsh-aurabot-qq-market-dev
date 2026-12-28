// Shared by both Pages builds. Keep DOM work outside framework render paths.
export const reduced = () => document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches
export const roll = { duration: 480, easing: 'cubic-bezier(.2,.8,.25,1)' }
export const fade = { duration: 200, easing: 'ease-out' }
export function timing(name: string) {
  // CSS minifiers can convert 500ms to .5s.
  const value = getComputedStyle(document.documentElement).getPropertyValue('--motion-' + name).trim()
  return parseFloat(value) * (value.endsWith('ms') ? 1 : 1000)
}

// Keep the new surfaces in place. Only mask visible content, never the entire scroll area.
const surfaces = new WeakMap<Element, Animation>()
export function reveal(root: Element | null, selector: string) {
  if (!root || reduced()) return
  const duration = timing('page')
  const tiles: [HTMLElement, number, boolean][] = []
  for (const node of root.querySelectorAll<HTMLElement>(selector)) {
    const box = node.getBoundingClientRect()
    if (box.top >= innerHeight) break
    if (!box.width || box.bottom < 0) continue
    const distance = Math.max(0, box.left / innerWidth + box.top / innerHeight)
    tiles.push([node, Math.min(.42, distance * .26), box.height < innerHeight * 1.5])
    if (tiles.length >= 24) break
  }
  const mask = CSS.supports('mask-image', 'linear-gradient(black,transparent)')
  const animations = tiles.map(([node, offset, small]) => {
    const fog = { maskImage: 'linear-gradient(to bottom right, #000 33%, #0001 67%)', maskSize: '300% 300%' }
    const frames = small && mask ? [
      { ...fog, maskPosition: '100% 100%' }, { ...fog, maskPosition: '0% 0%' },
    ] : [{ opacity: .45 }, { opacity: 1 }]
    const animation = node.animate(frames, {
      duration: duration * (1 - offset), delay: duration * offset, fill: 'backwards',
      easing: 'cubic-bezier(.22,.55,.28,1)',
    })
    const surface = node.parentElement
    if (surface?.matches('.ab-card,.figure-trigger')) {
      surfaces.set(surface, animation)
      surface.dataset.silhouette = ''
      const release = () => {
        if (surfaces.get(surface) !== animation) return
        surfaces.delete(surface)
        delete surface.dataset.silhouette
      }
      void animation.finished.then(release, release)
    }
    return animation
  })
  return () => animations.forEach(animation => animation.cancel())
}

// Capture the old palette alone. The live DOM stays interactive underneath.
let palette: ViewTransition | undefined
export function stopPalette() {
  if (!palette) return
  palette.skipTransition()
  palette = undefined
  document.documentElement.style.removeProperty('view-transition-name')
  delete document.documentElement.dataset.abPalette
}

export function repaint(change: () => void | Promise<void>) {
  stopPalette()
  if (reduced() || !document.startViewTransition ||
      !CSS.supports('mask-image', 'linear-gradient(black,transparent)')) {
    void change()
    return
  }
  const root = document.documentElement
  root.dataset.abPalette = ''
  root.style.viewTransitionName = 'ab-palette'
  const current = palette = document.startViewTransition(() => {
    if (current !== palette) return
    root.style.removeProperty('view-transition-name')
    return change()
  })
  const finish = () => {
    if (current !== palette) return
    palette = undefined
    root.style.removeProperty('view-transition-name')
    delete root.dataset.abPalette
  }
  void current.ready.catch(() => {})
  void current.finished.then(finish, finish)
}

// One delegated listener. Each outgoing card fades independently.
export function followCards(selector: string, gradient: string) {
  const events = new AbortController()
  const { signal } = events
  let card: HTMLElement | null = null
  let frame = 0
  let x = 0, y = 0
  let target: Element | undefined
  function hide() {
    cancelAnimationFrame(frame)
    frame = 0
    card?.removeAttribute('data-lit')
    card = null
    target = undefined
  }
  function paint() {
    frame = 0
    const next = target?.closest<HTMLElement>(selector)
    target = undefined
    if (!next?.isConnected) return hide()
    const rect = next.getBoundingClientRect()
    if (card !== next) {
      card?.removeAttribute('data-lit')
      card = next
      card.classList.add('page-spot')
      card.style.setProperty('--spot', gradient)
      card.dataset.lit = ''
    }
    card.style.setProperty('--spot-x', Math.round(x - rect.left) + 'px')
    card.style.setProperty('--spot-y', Math.round(y - rect.top) + 'px')
  }
  document.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse' || e.buttons || reduced()) return hide()
    target = e.target as Element
    x = e.clientX
    y = e.clientY
    if (!frame) frame = requestAnimationFrame(paint)
  }, { passive: true, signal })
  document.addEventListener('pointerleave', hide, { signal })
  document.addEventListener('visibilitychange', hide, { signal })
  window.addEventListener('blur', hide, { signal })
  window.addEventListener('scroll', hide, { capture: true, passive: true, signal })
  return () => { events.abort(); hide() }
}
