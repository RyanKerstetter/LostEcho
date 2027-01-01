import fs from 'node:fs'
import path from 'node:path'
import type { Blueprint } from '../sim/ships/blueprint.ts'
import { shipProblems } from '../sim/ships/checks.ts'
import { readDesigns } from '../sim/ships/read.ts'

/** The ships that every player can use: everything in the files of a folder. The ship editor's EXPORT key makes such files. */
export function readPublicShips(folder: string): Blueprint[] {
  if (!fs.existsSync(folder)) return []
  const all: Blueprint[] = []
  for (const name of fs.readdirSync(folder).sort()) {
    if (!name.endsWith('.json')) continue
    try {
      const { ships, unread } = readDesigns(JSON.parse(fs.readFileSync(path.join(folder, name), 'utf8')))
      all.push(...ships)
      if (Object.values(unread).some((items) => items.length > 0)) console.error(`Not all of ${name} can be read.`)
    } catch (error) {
      console.error(`Can't read the public ship ${name}:`, error)
    }
  }
  for (const ship of all) {
    const problems = shipProblems(ship).map(({ text, ids }) => [text, ...ids].join(' '))
    if (problems.length > 0) console.error(`The public ship ${ship.name} can't be used: ${problems.join(', ')}`)
  }
  return all
}
