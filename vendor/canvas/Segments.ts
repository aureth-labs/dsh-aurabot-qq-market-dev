import React, { useRef } from 'react'
import { stretchSelection } from './react-bits/RubberSegment.ts'
export function useSegmentTrack(value: unknown, enabled = true, optionsKey?: number | string) {
  const track = useRef(null)
  React.useLayoutEffect(() => {
    const node: HTMLElement = track.current
    if (!node) return
    const selected = node.querySelector<HTMLElement>('button[aria-pressed=true],button[aria-selected=true]')
    if (!enabled || !selected) {
      node.removeAttribute('data-measured')
      return
    }
    let previous = ''
    const measure = () => {
      const { offsetLeft: x, offsetTop: y, offsetWidth: w, offsetHeight: h } = selected
      if (!w || !h) {
        previous = ''
        node.removeAttribute('data-measured')
        return
      }
      const bounds = [x, y, w, h].join(',')
      if (bounds === previous) return
      previous = bounds
      if (node.hasAttribute("data-measured")) stretchSelection(node, x, y, w, h)
      node.style.setProperty('--segment-x', x + 'px')
      node.style.setProperty('--segment-y', y + 'px')
      node.style.setProperty('--segment-width', w + 'px')
      node.style.setProperty('--segment-height', h + 'px')
      node.setAttribute('data-measured', '')
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    for (const child of node.children) observer.observe(child)
    return () => observer.disconnect()
  }, [value, enabled, optionsKey])
  return track
}
