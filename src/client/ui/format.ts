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
