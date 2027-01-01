/**
 * Small readers for data from outside, such as files and messages from a browser. They are put together into bigger ones, and
 * nothing gets through that isn't exactly right.
 */

/** Takes something unknown and gives it back with a type, or throws if it isn't that. */
export type Reader<T> = (value: unknown) => T
export type Readers<T> = { [K in keyof T]-?: Reader<T[K]> }

class Unreadable extends Error {}
export const refuse = (): never => {
  throw new Unreadable()
}

/** Turns a reader into one that gives null for what it can't read. */
export const attempt =
  <T>(reader: Reader<T>) =>
  (value: unknown): T | null => {
    try {
      return reader(value)
    } catch (error) {
      if (error instanceof Unreadable) return null
      throw error
    }
  }

export const number =
  (least = -Infinity, most = Infinity): Reader<number> =>
  (value) =>
    Number.isFinite(value) && (value as number) >= least && (value as number) <= most ? (value as number) : refuse()

export const whole =
  (least: number, most: number): Reader<number> =>
  (value) =>
    Number.isInteger(value) ? number(least, most)(value) : refuse()

export const flag: Reader<boolean> = (value) => (typeof value === 'boolean' ? value : refuse())

export const text =
  (longest: number): Reader<string> =>
  (value) =>
    typeof value === 'string' && value.length <= longest ? value : refuse()

export const oneOf =
  <T extends string>(options: readonly T[]): Reader<T> =>
  (value) =>
    options.includes(value as T) ? (value as T) : refuse()

/** A name that a player gives something: one line of up to 24 characters. */
export const LONGEST_NAME = 24
export const name: Reader<string> = (value) => {
  const typed = typeof value === 'string' ? value.trim() : ''
  return typed !== '' && typed.length <= LONGEST_NAME && !/\p{C}/u.test(typed) ? typed : refuse()
}

/** A name for the program itself, which may also end up in a file name. */
export const id: Reader<string> = (value) =>
  typeof value === 'string' && /^[A-Za-z0-9-]{1,48}$/.test(value) ? value : refuse()

export const nullable =
  <T>(reader: Reader<T>): Reader<T | null> =>
  (value) =>
    value === null ? null : reader(value)

export const optional =
  <T>(reader: Reader<T>): Reader<T | undefined> =>
  (value) =>
    value === undefined ? undefined : reader(value)

export const list =
  <T>(item: Reader<T>, most: number): Reader<T[]> =>
  (value) =>
    Array.isArray(value) && value.length <= most ? value.map(item) : refuse()

/** Any object, with whatever is in it. */
export const fields: Reader<Record<string, unknown>> = (value) =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : refuse()

/** An object with exactly these fields. Any others are left out. */
export const object =
  <T extends object>(readers: Readers<T>): Reader<T> =>
  (value) => {
    const from = fields(value)
    const result: Partial<T> = {}
    for (const key of Object.keys(readers) as (keyof T & string)[]) {
      const read = readers[key](from[key])
      if (read !== undefined) result[key] = read
    }
    return result as T
  }

/** An object that has ids for names, such as a tank for each thruster. */
export const byId =
  <T>(item: Reader<T>, most: number): Reader<Record<string, T>> =>
  (value) => {
    const entries = Object.entries(fields(value))
    if (entries.length > most) refuse()
    return Object.fromEntries(entries.map(([key, entry]) => [id(key), item(entry)]))
  }

/** One of several kinds of object that are told apart by their `type`. Give the readers for the other fields of each. */
export const byType =
  <T extends { type: string }>(kinds: {
    [K in T['type']]: Readers<Omit<Extract<T, { type: K }>, 'type'>>
  }): Reader<T> =>
  (value) => {
    const type = oneOf(Object.keys(kinds) as T['type'][])(fields(value).type)
    return { type, ...object(kinds[type] as Readers<object>)(value) } as T
  }
