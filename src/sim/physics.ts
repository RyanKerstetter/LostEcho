/** Physical constants and formulas used by several systems. */

/** Standard gravity: one g, in m/s². */
export const G0 = 9.80665
export const SPEED_OF_LIGHT = 299_792_458
export const STEFAN_BOLTZMANN = 5.670374e-8
export const BOLTZMANN = 1.380649e-23
/** Sunlight in the middle of the asteroid belt, 2.7 times as far from the sun as Earth: a seventh of what falls there. */
export const SUNLIGHT_W_PER_M2 = 187

/** Share of a hot object's glow at wavelengths shorter than `microns` (the integral of Planck's law). */
function shareBelow(microns: number, temperatureK: number): number {
  const x = 14_387.77 / (microns * temperatureK)
  let sum = 0
  for (let n = 1; n <= 12; n++) {
    const term = (Math.exp(-n * x) / n) * (x ** 3 + (3 * x * x) / n + (6 * x) / (n * n) + 6 / (n * n * n))
    sum += term
    if (term < sum * 1e-6) break
  }
  return (15 / Math.PI ** 4) * sum
}

/**
 * Share of a hot object's glow that the ships' infrared sensors can see (3 to 5 microns). Cold objects glow at longer
 * wavelengths, so this rises steeply with temperature: about 1% at 290 K, 16% at 520 K and 31% at 1300 K.
 */
export const infraredShare = (temperatureK: number): number => shareBelow(5, temperatureK) - shareBelow(3, temperatureK)
