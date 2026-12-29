import type { ColorName } from './colors.ts'
import { h, setColor, setText } from './dom.ts'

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
  const cells = Object.fromEntries(Object.keys(names).map((name) => [name, h('output')])) as Record<
    K,
    HTMLOutputElement
  >
  return {
    element: h(
      'dl',
      { class: 'readings' },
      ...(Object.keys(names) as K[]).map((name) =>
        h('div', {}, h('dt', { text: names[name] }), h('dd', {}, cells[name])),
      ),
    ),
    set(name: K, text: string, color: ColorName = 'white'): void {
      setText(cells[name], text)
      setColor(cells[name], color)
    },
  }
}

/** A value with a key on either side of it that steps it down and up. */
export function createStepper(down: HTMLElement, up: HTMLElement) {
  const value = h('output')
  return { element: h('div', { class: 'stepper' }, down, value, up), value }
}
