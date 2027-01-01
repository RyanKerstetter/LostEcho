import { type AsteroidClass, type Mix, resourcesIn } from '../../sim/minerals.ts'

/** Numbers as the displays write them. */

/** 850 M, 12.3 KM, 104 KM. */
export function distanceText(metres: number): string {
  if (metres < 1000) return `${Math.round(metres)} M`
  const km = metres / 1000
  return `${km < 100 ? km.toFixed(1) : Math.round(km)} KM`
}

/** Where something is on the map, from the middle: '12.3 E  4.5 N', in kilometres. */
export const placeText = ({ x, z }: { x: number; z: number }): string =>
  `${Math.abs(x / 1000).toFixed(1)} ${x < 0 ? 'W' : 'E'}  ${Math.abs(z / 1000).toFixed(1)} ${z > 0 ? 'S' : 'N'}`

/** Above or below the middle of the belt: '+1.2 KM', '-0.4 KM'. */
export const heightText = (metres: number): string =>
  `${metres < 0 ? '-' : '+'}${Math.abs(metres / 1000).toFixed(1)} KM`

/** How far off something may be, give or take: '\u00b1 120 M'. */
export const errorText = (amount: string): string => `\u00b1 ${amount}`

export const speedText = (mps: number): string => `${Math.round(mps)} M/S`

/** Three digits, as headings are always written: 007, 090, 270. */
export const headingText = (degrees: number): string => String(Math.round(degrees) % 360).padStart(3, '0')

/** With its sign, so that up and down can't be confused: +12, -07. */
export const elevationText = (degrees: number): string =>
  `${degrees < -0.5 ? '-' : '+'}${String(Math.abs(Math.round(degrees))).padStart(2, '0')}`

/** Which way to look: '090 +12'. */
export const compassText = ({ headingDeg, elevationDeg }: { headingDeg: number; elevationDeg: number }): string =>
  `${headingText(headingDeg)} ${elevationText(elevationDeg)}`

export function clockText(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds))
  return `${String(Math.floor(whole / 60)).padStart(2, '0')}:${String(whole % 60).padStart(2, '0')}`
}

/** 1.4 KW, 62 KW, 5.2 MW. */
export function powerText(watts: number): string {
  const [value, unit] = watts >= 1e6 ? [watts / 1e6, 'MW'] : [watts / 1e3, 'KW']
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${unit}`
}

/** A flow of heat in kilowatts, without the unit: 0, 0.4, 62, -31. */
export function heatText(watts: number): string {
  const kw = watts / 1000
  if (Math.abs(kw) < 0.05) return '0'
  return Math.abs(kw) < 10 ? kw.toFixed(1) : String(Math.round(kw))
}

export const percentText = (share: number): string => `${share > 0 && share < 0.01 ? 1 : Math.floor(share * 100)}%`

/** 850 KG, 12.3 T, 940 T, and then in thousands, millions and billions of tonnes: 5.1 KT, 80 MT, 2.4 GT. */
export function massText(kg: number): string {
  if (kg < 1000) return `${Math.round(kg)} KG`
  const units = ['T', 'KT', 'MT', 'GT']
  const step = Math.min(units.length - 1, Math.floor(Math.log10(kg / 1000) / 3))
  const value = kg / 1000 / 1000 ** step
  return `${value < 100 ? value.toFixed(1) : Math.round(value)} ${units[step]}`
}

/** A number with a comma for every thousand: 25,000. */
export const countText = (count: number): string => Math.round(count).toLocaleString('en-US')

/** Square metres, with a decimal if there are only a few. */
export const areaText = (m2: number): string =>
  `${m2 < 9.95 && !Number.isInteger(m2) ? m2.toFixed(1) : countText(m2)} M\u00b2`

/** The same for one that was measured, without digits that mean nothing. */
export const roughAreaText = (m2: number): string => areaText(Number(m2.toPrecision(m2 < 100 ? 2 : 3)))

/** What part of something is a certain mineral, exact enough to find the rare ones: 31.4%, 0.52%, 0.003%. */
export function shareText(share: number): string {
  const percent = share * 100
  if (percent === 0) return '0%'
  return `${percent.toFixed(percent >= 1 ? 1 : percent >= 0.01 ? 2 : 3)}%`
}

export const classText = (of: AsteroidClass | undefined): string => (of === 'I' ? 'ICY' : of ? `${of}-TYPE` : '--')

export const volumeText = (m3: number): string => m3.toFixed(1)

/** Less than this of something can't be seen on any page. */
const NOTHING = 1e-6

/** What something is made of, the most first, and without the rock: 'IRON 62%  NICKEL 8.3%'. */
export function makeupText(mix: Mix): string {
  const has = resourcesIn(mix).filter((mineral) => mix[mineral] > NOTHING)
  const percent = (share: number) => (share < 0.1 ? shareText(share) : `${Math.round(share * 100)}%`)
  return has.map((mineral) => `${mineral.toUpperCase()} ${percent(mix[mineral])}`).join('  ') || 'ROCK'
}
