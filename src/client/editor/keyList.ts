import { h } from '../ui/dom.ts'
import type { Stage } from './workspace.ts'

/** The keys of the editor, for the page that lists them. They are the same as in other 3D programs. */

type Row = [keys: string, does: string]

const VIEW: Row[] = [
  ['MMB / RMB DRAG', 'TURN'],
  ['SHIFT + DRAG', 'PAN'],
  ['WHEEL', 'ZOOM'],
  ['1  3  7', 'FRONT  RIGHT  TOP'],
  ['9', 'OTHER SIDE'],
  ['5', 'PERSPECTIVE'],
  ['.  HOME', 'SELECTED  ALL'],
]
const FILE: Row[] = [
  ['TAB', 'NEXT TAB'],
  ['CTRL + Z  Y', 'UNDO  REDO'],
  ['CTRL + S', 'SAVE'],
  ['CTRL + SHIFT + S', 'SAVE AS'],
  ['CTRL + O', 'OPEN'],
  ['F2', 'NAME'],
  ['T  N', 'SIDE BARS'],
]
const EDIT: Row[] = [
  ['SHIFT + A', 'ADD'],
  ['G', 'MOVE'],
  ['X  Y  Z  0-9', 'ALONG AXIS, BY'],
  ['R', 'TURN 90'],
  ['J  K  L', 'TURN X  Y  Z'],
  ['SHIFT + D', 'COPY'],
  ['X', 'DELETE'],
  ['A  ALT + A', 'ALL  NONE'],
  ['CTRL + I', 'INVERT'],
  ['ENTER  ESC', 'DONE  CANCEL'],
]
const STAGE: Record<Stage, Row[]> = {
  hull: [
    ...EDIT,
    ['E', 'EXTRUDE'],
    ['CTRL + CLICK', 'CUT (BOX)'],
    ['DOUBLE CLICK', 'WHOLE WALL'],
    ['ALT + Z', 'X-RAY'],
  ],
  layout: [...EDIT, ['PGDN  PGUP', 'LAYER'], ['H  ALT + H', 'HIDE  SHOW']],
  config: [['CLICK', 'ON / OFF LINE']],
}

export const createKeyList = (stage: Stage): HTMLElement =>
  h(
    'dl',
    { class: 'key-list' },
    ...[STAGE[stage], VIEW, FILE].map((rows) =>
      h('div', {}, ...rows.flatMap(([keys, does]) => [h('dt', { text: keys }), h('dd', { text: does })])),
    ),
  )
