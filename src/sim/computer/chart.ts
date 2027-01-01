import type { Rock } from '../belt.ts'
import { distance, type Vec3 } from '../math/vec3.ts'
import type { Mix } from '../minerals.ts'

/** What a spectrometer found out about a rock. */
export interface Survey {
  /** What comes off it now. */
  mix: Mix
  massKg: number
  /** How much has been mined from it. */
  takenKg: number
}

/** A rock as a team knows it: as it was when one of its ships last saw it. A newer version of it is always a new object. */
export interface KnownRock extends Rock {
  survey: Survey | null
  /** The player wants to be able to find it again. */
  saved: boolean
}

const CELL_M = 50_000
const cellOf = (metres: number): number => Math.floor(metres / CELL_M)
const keyOf = (x: number, z: number): string => `${x},${z}`

/** The rocks that one team has seen. Its ships steer around them. It can hold a great many, so they can be found by place. */
export class Chart {
  private readonly rocks = new Map<string, KnownRock>()
  private readonly cells = new Map<string, Map<string, KnownRock>>()

  get size(): number {
    return this.rocks.size
  }

  [Symbol.iterator](): Iterator<KnownRock> {
    return this.rocks.values()
  }

  has(id: string): boolean {
    return this.rocks.has(id)
  }

  get(id: string): KnownRock | undefined {
    return this.rocks.get(id)
  }

  /** Writes down what a rock looks like now. What was found out about it before stays. */
  see({ id, position, radiusM, seed, class: of }: Rock): void {
    const before = this.rocks.get(id)
    const looks = { id, position, radiusM, seed, ...(of && { class: of }) }
    this.put({ ...looks, survey: before?.survey ?? null, saved: before?.saved ?? false })
  }

  put(rock: KnownRock): void {
    this.rocks.set(rock.id, rock)
    const key = keyOf(cellOf(rock.position.x), cellOf(rock.position.z))
    const cell = this.cells.get(key)
    if (cell) cell.set(rock.id, rock)
    else this.cells.set(key, new Map([[rock.id, rock]]))
  }

  delete(id: string): void {
    const rock = this.rocks.get(id)
    if (!rock) return
    this.rocks.delete(id)
    this.cells.get(keyOf(cellOf(rock.position.x), cellOf(rock.position.z)))?.delete(id)
  }

  clear(): void {
    this.rocks.clear()
    this.cells.clear()
  }

  near(place: Vec3, withinM: number): KnownRock[] {
    const found: KnownRock[] = []
    const { x, z } = place
    for (let i = cellOf(x - withinM); i <= cellOf(x + withinM); i++)
      for (let j = cellOf(z - withinM); j <= cellOf(z + withinM); j++)
        for (const rock of this.cells.get(keyOf(i, j))?.values() ?? [])
          if (distance(rock.position, place) < withinM) found.push(rock)
    return found
  }
}
