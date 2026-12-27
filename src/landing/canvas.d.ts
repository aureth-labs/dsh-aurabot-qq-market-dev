import type { ComponentType, ComponentProps, ReactNode, Ref, RefObject } from 'react'

export type Mode = 'dark' | 'light'
export type Appearance = { accent: string; mode: Mode; scheme: 'default' }
type Apply = (patch: Partial<Appearance> | null) => void
type Choice = { value: string; label: string }
export function useSegmentTrack(value: string, enabled: boolean, key: string): RefObject<HTMLElement | null>
export const FlowNumber: ComponentType<{ value: string | number }>
export const presets: { name: string; accent: string }[]
export const modes: Choice[]
export function listenForButtonHints(root: HTMLElement): (() => void) | undefined
export const BrandMark: ComponentType<{ brand: { icon: string; dark: boolean } }>
export const CanvasArtwork: ComponentType<{ accent: string; dark: boolean }>
export const PointerLight: ComponentType
export const PaletteTile: ComponentType<{
  accent: string
  name: string
  selected: boolean
  visibleMode: Mode
  scheme: 'default'
  apply: Apply
}>
export function usePaletteTransition(
  appearance: Appearance,
  change: (next: Appearance) => void,
): { picker: RefObject<HTMLDivElement | null>; apply: Apply }
export function revealContent(
  node: HTMLElement | null,
  options?: { distance?: number; duration?: number; initialOpacity?: number; scale?: number },
): Animation | undefined
export const SegmentedControl: ComponentType<{
  options: (Choice & { controls?: string })[]
  value: string
  onChange: (value: string) => void
  fullWidth?: boolean
  kind?: 'tabs' | 'radio'
  'aria-label': string
  className?: string
}>
export const Select: ComponentType<{
  value: string
  options: Choice[]
  onChange: (value: string) => void
  ariaLabel: string
}>
export const Button: ComponentType<ComponentProps<'button'> & {
  variant?: 'primary' | 'soft' | 'ghost' | 'plain'
  buttonRef?: Ref<HTMLButtonElement>
}>
export const LinkButton: ComponentType<ComponentProps<'a'>>
export const Surface: ComponentType<ComponentProps<'article'> & { as?: 'article' | 'section' | 'div' }>
export const FieldControl: ComponentType<ComponentProps<'input'> & { elementRef?: Ref<HTMLInputElement> }>
export const EmptyState: ComponentType<{ title: string; action?: ReactNode }>
