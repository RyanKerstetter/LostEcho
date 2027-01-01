import type { Part } from '../../sim/components/kinds.ts'
import { type Fact, factsOf } from '../partFacts.ts'
import { h } from './dom.ts'

/** Names and values, one below the other. */
export const createFactList = (facts: readonly Fact[]): HTMLElement =>
  h(
    'dl',
    { class: 'readings facts' },
    ...facts.map(({ name, value }) => h('div', {}, h('dt', { text: name }), h('dd', { text: value }))),
  )

/** The numbers of a component. */
export const createFacts = (part: Part): HTMLElement => createFactList(factsOf(part))
