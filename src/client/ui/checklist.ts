import type { ColorName } from './colors.ts'
import { h, key, setColor, setText } from './dom.ts'
import { errorText } from './format.ts'

/** A list of things that are either so or not, each with a box in front of it. */
export function createChecklist(items: readonly string[]) {
  const rows = items.map((text) => h('li', { text }))
  return {
    element: h('ul', { class: 'checklist' }, ...rows),
    set(checked: readonly boolean[]): void {
      rows.forEach((row, i) => {
        row.classList.toggle('checked', checked[i])
        setColor(row, checked[i] ? 'white' : 'grey')
      })
    },
  }
}

/** Readings in two columns, each with its name: RANGE 12.3 KM. */
export function createReadings<K extends string>(names: Record<K, string>) {
  const cells = {} as Record<K, HTMLOutputElement>
  const rows = {} as Record<K, HTMLElement>
  for (const name of Object.keys(names) as K[]) {
    cells[name] = h('output')
    rows[name] = h('div', {}, h('dt', { text: names[name] }), h('dd', {}, cells[name]))
  }
  return {
    element: h('dl', { class: 'readings' }, ...Object.values<HTMLElement>(rows)),
    /** Whether something is listed at all. */
    show(name: K, isShown: boolean): void {
      rows[name].hidden = !isShown
    },
    set(name: K, text: string, color: ColorName = 'white'): void {
      setText(cells[name], text)
      setColor(cells[name], color)
    },
  }
}

/** Measurements one below the other, each with how far off it may be: SIZE 1.2 KM \u00b1 165 M. */
export function createMeasured<K extends string>(names: Record<K, string>) {
  const rows = {} as Record<K, { row: HTMLElement; value: HTMLElement; error: HTMLElement }>
  for (const name of Object.keys(names) as K[]) {
    const [value, error] = [h('output'), h('output')]
    rows[name] = { value, error, row: h('li', {}, h('span', { text: names[name] }), value, error) }
  }
  return {
    element: h('ul', { class: 'measured' }, ...Object.values<{ row: HTMLElement }>(rows).map(({ row }) => row)),
    show(name: K, isShown: boolean): void {
      rows[name].row.hidden = !isShown
    },
    set(name: K, value: string | null, error: string | null): void {
      setText(rows[name].value, value ?? '--')
      setText(rows[name].error, value !== null && error !== null ? errorText(error) : '')
    },
  }
}

/** Keys of which one is chosen. `onChange` is called when another one is. */
export function createChoice<T>(
  options: readonly (readonly [value: T, text: string])[],
  first: T,
  onChange = () => {},
) {
  let chosen = first
  const keys = options.map(([value, text]) => ({ value, item: key(text, () => set(value)) }))
  const show = () => keys.forEach(({ value, item }) => item.set({ lit: value === chosen }))
  const set = (value: T) => {
    chosen = value
    show()
    onChange()
  }
  show()
  return { element: h('div', { class: 'choices' }, ...keys.map(({ item }) => item.element)), chosen: () => chosen }
}

/** Fills a list with one element for each thing, made when it is first needed and kept for as long as it is there. */
export function createRows<T, R extends { element: HTMLElement; update(item: T): void }>(
  list: HTMLElement,
  keyOf: (item: T) => string,
  create: (item: T) => R,
) {
  const rows = new Map<string, R>()
  return (items: readonly T[]): void => {
    const wanted = new Set(items.map(keyOf))
    for (const known of rows.keys()) if (!wanted.has(known)) rows.delete(known)
    const elements = items.map((item) => {
      let row = rows.get(keyOf(item))
      if (!row) rows.set(keyOf(item), (row = create(item)))
      row.update(item)
      return row.element
    })
    if (elements.length !== list.children.length || elements.some((element, i) => element !== list.children[i]))
      list.replaceChildren(...elements)
  }
}

/** A value with a key on either side of it that steps it down and up. */
export function createStepper(down: HTMLElement, up: HTMLElement) {
  const value = h('output')
  return { element: h('div', { class: 'stepper' }, down, value, up), value }
}
