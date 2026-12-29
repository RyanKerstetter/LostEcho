import type { ColorName } from './colors.ts'

type Child = Node | string | null | false

interface Options {
  class?: string
  text?: string
  color?: ColorName
  onclick?: (event: MouseEvent) => void
}

/** Makes an element, with its classes, text and children. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, options: Options = {}, ...children: Child[]) {
  const element = document.createElement(tag)
  if (options.class) element.className = options.class
  if (options.text !== undefined) element.textContent = options.text
  if (options.color) element.dataset.color = options.color
  if (options.onclick) element.addEventListener('click', options.onclick as EventListener)
  element.append(...children.filter((child): child is Node | string => child !== null && child !== false))
  return element
}

/** A key on the edge of a display. Lit keys are filled in. */
export interface Key {
  element: HTMLButtonElement
  set(state: { text?: string; lit?: boolean; disabled?: boolean; color?: ColorName }): void
}

export function key(text: string, onPress: () => void, options: { color?: ColorName; class?: string } = {}): Key {
  const element = h('button', {
    class: `key ${options.class ?? ''}`.trim(),
    text,
    color: options.color ?? 'cyan',
  })
  element.type = 'button'
  element.addEventListener('click', () => {
    onPress()
    // Leave the keyboard free for shortcuts after a click.
    element.blur()
  })
  return {
    element,
    set({ text: newText, lit, disabled, color }) {
      if (newText !== undefined) setText(element, newText)
      if (lit !== undefined && element.classList.contains('lit') !== lit) {
        element.classList.toggle('lit', lit)
        element.setAttribute('aria-pressed', String(lit))
      }
      if (disabled !== undefined && element.disabled !== disabled) element.disabled = disabled
      if (color !== undefined) setColor(element, color)
    },
  }
}

/** Changes text only when it is different, so that the browser has nothing to redraw when nothing changed. */
export function setText(element: Element, text: string): void {
  if (element.textContent !== text) element.textContent = text
}

export function setColor(element: HTMLElement, color: ColorName): void {
  if (element.dataset.color !== color) element.dataset.color = color
}

/** Sets a CSS variable, such as the fill of a bar. */
export function setVariable(element: HTMLElement, name: string, value: string): void {
  if (element.style.getPropertyValue(name) !== value) element.style.setProperty(name, value)
}
