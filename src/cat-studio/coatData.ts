import type { Shape } from './shape'

/** Sparse vertex colors for the exact cat mesh revision used when painting. */
/** `solid` is a Route B native-seed fallback: a flat base color without a painted vertex map. */
export type CatCoat = { asset: string; vertices: string; fur?: string; shape?: Shape; solid?: string }

export function isCatCoat(value: unknown): value is CatCoat {
  if (!value || typeof value !== 'object') return false
  const coat = value as Partial<CatCoat>
  return typeof coat.asset === 'string' && typeof coat.vertices === 'string'
}
