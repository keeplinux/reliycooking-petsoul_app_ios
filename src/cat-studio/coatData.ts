import type { Shape } from './shape'

/** Sparse vertex colors for the exact cat mesh revision used when painting. */
/** `solid` is a Route B native-seed fallback: a flat base color without a painted vertex map. */
/** `preset` is the Route B native-seed override: a simplified native palette drawn through the studio pattern pipeline. */
export type CatCoatPreset = { base: string; accent: string; pattern: 'solid' | 'bicolor' }
export type CatCoat = { asset: string; vertices: string; fur?: string; shape?: Shape; solid?: string; preset?: CatCoatPreset }

export function isCatCoat(value: unknown): value is CatCoat {
  if (!value || typeof value !== 'object') return false
  const coat = value as Partial<CatCoat>
  return typeof coat.asset === 'string' && typeof coat.vertices === 'string'
}
