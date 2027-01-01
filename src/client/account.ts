import type { ClientMessage, SaveProblem, ServerMessage } from '../net/protocol.ts'
import { type Blueprint, findBlueprint } from '../sim/ships/blueprint.ts'

export type AccountMessage = Extract<ServerMessage, { type: 'account' | 'saved' | 'deleted' | 'notSaved' }>

/** The player's account as this page knows it: their own ships, and those that everyone has. */
export class Account {
  name = ''
  mine: readonly Blueprint[] = []
  shared: readonly Blueprint[] = []
  lastShip: string | null = null
  /** Goes up with every change, so that lists know when to show themselves again. */
  version = 0
  /** Why the last ship couldn't be saved. */
  problem: SaveProblem | null = null

  private readonly send: (message: ClientMessage) => void

  constructor(send: (message: ClientMessage) => void) {
    this.send = send
  }

  receive(message: AccountMessage): void {
    this.version++
    switch (message.type) {
      case 'account': {
        const { name, mine, shared, lastShip } = message.account
        Object.assign(this, { name, mine, shared, lastShip })
        return
      }
      case 'saved':
        this.mine = [...this.mine.filter(({ id }) => id !== message.ship.id), message.ship]
        return
      case 'deleted':
        this.mine = this.mine.filter(({ id }) => id !== message.id)
        return
      case 'notSaved':
        this.problem = message.reason
    }
  }

  /** Asks the server to save a ship. It is saved once `isSaved` says so. */
  save(ship: Blueprint): void {
    this.problem = null
    this.send({ type: 'save', ship })
  }

  remove(id: string): void {
    this.send({ type: 'delete', id })
  }

  find(id: string): Blueprint | null {
    return findBlueprint(id, this.mine, this.shared)
  }

  /** Public ships belong to everyone, so nobody can change them. */
  isPublic(id: string): boolean {
    return findBlueprint(id, this.shared) !== null
  }

  /** Whether a ship is saved just as it is. */
  isSaved(ship: Blueprint): boolean {
    const saved = this.find(ship.id)
    return saved !== null && isSame(saved, ship)
  }
}

/** Whether two things have the same in them, in whatever order. */
export function isSame(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  const [left, right] = [a as Record<string, unknown>, b as Record<string, unknown>]
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].every((key) => isSame(left[key], right[key]))
}
