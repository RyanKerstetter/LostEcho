/** Whatever is too long for its place scrolls when you pull it up or down, so nothing needs a scroll bar. */

/** Moving less than this is still a click. */
const PULLED_PX = 5
/** What has a use of its own for being dragged. */
const OWN_DRAG = 'input, select, textarea, canvas, [draggable="true"]'

interface Pull {
  box: HTMLElement
  startY: number
  startTop: number
  isMoving: boolean
}

/** The nearest box around something that has more in it than it shows. */
function longBoxAround(element: Element | null): HTMLElement | null {
  for (let box = element; box instanceof HTMLElement; box = box.parentElement)
    if (box.scrollHeight > box.clientHeight + 1 && getComputedStyle(box).overflowY === 'auto') return box
  return null
}

export function installPullScroll(root: HTMLElement): void {
  let pull: Pull | null = null

  root.addEventListener('pointerdown', (event) => {
    pull = null
    // Fingers scroll by themselves.
    if (event.button !== 0 || event.pointerType === 'touch' || !(event.target instanceof Element)) return
    if (event.target.closest(OWN_DRAG)) return
    const box = longBoxAround(event.target)
    if (box) pull = { box, startY: event.clientY, startTop: box.scrollTop, isMoving: false }
  })
  window.addEventListener('pointermove', (event) => {
    if (!pull) return
    // The button was let go of outside the window.
    if (event.buttons === 0) return end()
    const moved = event.clientY - pull.startY
    if (!pull.isMoving && Math.abs(moved) < PULLED_PX) return
    pull.isMoving = true
    root.classList.add('pulling')
    pull.box.scrollTop = pull.startTop - moved
  })
  const end = () => {
    pull = null
    root.classList.remove('pulling')
  }
  window.addEventListener('pointerup', () => {
    if (pull?.isMoving) {
      // What was under the pointer hasn't been clicked.
      const swallow = (event: Event) => {
        event.stopPropagation()
        event.preventDefault()
      }
      window.addEventListener('click', swallow, { capture: true, once: true })
      setTimeout(() => window.removeEventListener('click', swallow, { capture: true }))
    }
    end()
  })
  window.addEventListener('pointercancel', end)
}
