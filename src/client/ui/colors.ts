import type { Condition } from '../../sim/components/condition.ts'

/**
 * The display colours. As in a real cockpit, each one always means the same thing:
 *
 * green: yours, working, switched on. cyan: something you can press or set. purple: where you are going.
 * yellow: caution, and radio signals. red: warning, and heat signals. blue: rocks. white: readings and radar echoes.
 *
 * The same values are in styles.css.
 */
export const COLORS = {
  black: '#000000',
  white: '#ffffff',
  grey: '#949ca1',
  line: '#4a5258',
  green: '#00f050',
  cyan: '#00e5ff',
  purple: '#d774ff',
  yellow: '#ffe600',
  red: '#ff4136',
  blue: '#5b95ff',
} as const

export type ColorName = keyof typeof COLORS

/** A colour with some transparency. `alpha` is 0 to 1. */
export function fade(color: string, alpha: number): string {
  const value = Math.round(Math.max(0, Math.min(1, alpha)) * 255)
  return color + value.toString(16).padStart(2, '0')
}

export const CONDITION_COLOR: Record<Condition, ColorName> = {
  good: 'green',
  damaged: 'yellow',
  critical: 'red',
  destroyed: 'grey',
}
