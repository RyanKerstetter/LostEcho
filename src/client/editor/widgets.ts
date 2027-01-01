import { h, key, type Key } from '../ui/dom.ts'

/** Small pieces that the pages of the editor are put together from. */

/** Fills an element, and again whenever `state` is different. Whatever had the keyboard keeps it, if it is still there. */
export function createFiller(element: HTMLElement) {
  let shown: string | null = null
  return (state: string, make: () => (HTMLElement | false | null)[]): void => {
    if (state === shown) return
    shown = state
    const focused = element.contains(document.activeElement)
      ? (document.activeElement as HTMLElement).dataset.name
      : undefined
    element.replaceChildren(...make().filter((child) => child !== null && child !== false))
    if (focused) element.querySelector<HTMLElement>(`[data-name="${focused}"]`)?.focus()
  }
}

/** Gives an element a name, by which it is found again after its page was made anew. */
export function named<T extends HTMLElement>(element: T, name: string): T {
  element.dataset.name = name
  return element
}

const FORGETS_MS = 2500

/** A key that loses something, so that it has to be pressed twice if `isRisky` says so. */
export function createSureKey(text: string, isRisky: () => boolean, onSure: () => void, options = {}): Key {
  let timer: ReturnType<typeof setTimeout> | undefined
  const reset = () => {
    clearTimeout(timer)
    timer = undefined
    item.set({ text, lit: false, color: 'cyan' })
  }
  const item = key(
    text,
    () => {
      if (isRisky() && timer === undefined) {
        item.set({ text: 'SURE', lit: true, color: 'yellow' })
        timer = setTimeout(reset, FORGETS_MS)
        return
      }
      reset()
      onSure()
    },
    options,
  )
  return item
}

/** A key that lets the player pick a file. */
export function createFileKey(text: string, onPick: (file: File) => void): HTMLElement {
  const input = h('input')
  Object.assign(input, { type: 'file', accept: '.json,application/json', hidden: true })
  input.setAttribute('aria-label', text.toLowerCase())
  input.addEventListener('change', () => {
    const file = input.files?.[0]
    // Without this, picking the same file again would do nothing.
    if (file) void Promise.resolve(onPick(file)).finally(() => (input.value = ''))
  })
  return h('span', {}, key(text, () => input.click()).element, input)
}

export interface Option {
  value: string
  text: string
  disabled?: boolean
}

/** A list to choose one thing from. */
export function createSelect(
  name: string,
  options: readonly Option[],
  value: string,
  onChoose: (value: string) => void,
) {
  const element = named(h('select'), name)
  element.setAttribute('aria-label', name)
  element.append(
    ...options.map(({ value: id, text, disabled = false }) => {
      const option = h('option', { text })
      option.value = id
      option.disabled = disabled
      return option
    }),
  )
  element.value = value
  element.addEventListener('change', () => {
    onChoose(element.value)
    element.blur()
  })
  return element
}

/** A field for a name. It is taken over with Enter, or by going somewhere else. */
export function createField(
  name: string,
  value: string,
  onChange: (value: string) => void,
  placeholder = '',
): HTMLInputElement {
  const element = named(h('input'), name)
  Object.assign(element, { type: 'text', value, placeholder, maxLength: 24, spellcheck: false, autocomplete: 'off' })
  element.setAttribute('aria-label', name)
  element.addEventListener('change', () => onChange(element.value))
  element.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') element.value = value
    if (event.key === 'Enter' || event.key === 'Escape') element.blur()
  })
  return element
}
