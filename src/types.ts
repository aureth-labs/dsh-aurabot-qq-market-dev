export const CATEGORIES = ['tool', 'social', 'prompt'] as const
export type Category = (typeof CATEGORIES)[number]
export const manifestCategories = [...CATEGORIES, 'adapter', 'service', 'platform', 'creative', 'desktop', 'manage'] as const
export function categoryOf(category?: string, kind?: string): Category {
  if (category === 'prompt' || category === 'creative') return 'prompt'
  if (category !== 'tool' && (kind === 'adapter' || kind === 'service')) return 'social'
  return ['social', 'service', 'platform', 'adapter'].includes(category || '') ? 'social' : 'tool'
}

export const CAPABILITIES = [
  'network',
  'filesystem',
  'process',
  'dynamic-code',
  'plugin-config',
  'plugin-internals',
] as const
export type Capability = (typeof CAPABILITIES)[number]

export interface Artifact {
  mirror?: string

  url: string

  sha256: string

  size: number
}

export const MODULE_KINDS = ['plugin', 'adapter', 'service'] as const
export type ModuleKind = (typeof MODULE_KINDS)[number]

export interface AurabotManifest {
  displayName?: string

  panel?: string
  category: (typeof manifestCategories)[number]
  capabilities: Capability[]

  minPluginVersion: string

  api: number

  provides?: string[]
  requires?: string[]
  requiredPlugins?: string[]
  kind?: ModuleKind
  protocol?: string

  platforms?: string[]
}

export interface PackageManifest {
  name: string
  version: string
  main?: string
  description?: string
  license?: string
  author?: string | { name?: string }
  aurabot: AurabotManifest
}

export interface Source {
  url: string

  owner?: string
}

export interface MarketEntry {
  packageName?: string

  id: string
  owner: string
  name: string
  version: string
  updatedAt: string
  displayName: string
  description: string

  panel: string
  category: Category
  capabilities: Capability[]
  kind: ModuleKind
  platforms: string[]
  provides?: string[]
  requires: string[]
  requiredPlugins?: string[]
  minPluginVersion: string
  api: number
  license: string
  author: string
  artifact: Artifact

  source: string

  verified: boolean
}

export interface MarketPersona {
  updatedAt?: string
  source: string
  rawUrl: string
  description?: string
  tags?: string[]
  referenceImages?: string[]
  characterCount?: number
  id: string
  name: string
  size: number
  sha256: string
}

export interface MarketScript {
  updatedAt?: string
  category?: Category
  id: string
  name: string
  description?: string
  version?: string
  author?: string
  tags?: string[]
  source: string
  rawUrl: string
  mirror?: string
  size: number
  sha256: string
}

export interface MarketIndex {
  personas?: MarketPersona[]
  scripts?: MarketScript[]
  schema: 2
  generatedAt: string
  entries: MarketEntry[]
}
