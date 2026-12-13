import test from 'node:test'
import assert from 'node:assert/strict'

import {
  EMPTY_VIEW, appendPreset, bulkTargets, groupBySection, matchesView, nextPending,
  statusCounts, viewIsFiltered,
} from './review.js'
import { blocksToContent, captionFromBrief, contentToBlocks, momentCaption } from './api.js'

const m = (id, extra = {}) => ({
  id, t: 0, status: 'proposed', origin: 'ai', suggestedBy: 'planner', sectionId: 's1',
  title: 'Local Development Setup', caption: '', contentBrief: '', ...extra,
})

test('captions tell screenshots in the same section apart', () => {
  assert.equal(
    momentCaption({ origin: 'ai', title: 'Setup', contentBrief: 'Illustrate what was on screen while the speaker said: “So if you click on code”. Edit this brief to say what the frame shows and why it matters.' }),
    '“So if you click on code”',
  )
  assert.equal(
    momentCaption({ origin: 'ai', title: 'Setup', contentBrief: 'Capture the settled terminal state after the clone.' }),
    'Terminal state after the clone',
  )
  assert.equal(
    captionFromBrief('Show the settled repository context for TrustCentral, including the repository state if available; this helps maintainers.'),
    'Repository context for TrustCentral',
  )
  assert.equal(
    momentCaption({ origin: 'ai', title: 'Setup', contentBrief: 'x', triage: { shows: 'VS Code with the repo open' } }),
    'VS Code with the repo open',
  )
  assert.equal(momentCaption({ origin: 'user', title: 'Pricing slide', contentBrief: 'Mine' }), 'Pricing slide')
  assert.equal(momentCaption({ origin: 'ai', title: 'Setup', contentBrief: '' }), 'Setup')
})

test('status tabs and search narrow what is shown', () => {
  const list = [
    m('a', { t: 10, caption: 'Clone the repo' }),
    m('b', { t: 70, status: 'accepted', caption: 'Architecture slide' }),
    m('c', { status: 'removed', origin: 'user', sectionId: 's2', caption: 'My frame' }),
    m('d', { triage: { verdict: 'noise', shows: 'Participant gallery' } }),
  ]
  const ids = (view) => list.filter((x) => matchesView(x, { ...EMPTY_VIEW, ...view })).map((x) => x.id)
  assert.deepEqual(ids({}), ['a', 'b', 'c', 'd'])
  assert.deepEqual(ids({ status: 'pending' }), ['a', 'd'])
  assert.deepEqual(ids({ status: 'removed' }), ['c'])
  assert.deepEqual(ids({ query: 'ARCHITECTURE' }), ['b'])
  assert.deepEqual(ids({ query: '1:10' }), ['b'])
  assert.deepEqual(ids({ query: 'participant gallery' }), ['d'])
  assert.deepEqual(statusCounts(list), { all: 4, pending: 2, accepted: 1, removed: 1 })
  assert.equal(viewIsFiltered(EMPTY_VIEW), false)
  assert.equal(viewIsFiltered({ ...EMPTY_VIEW, query: ' x ' }), true)
})

test('moments group under plan sections in plan order, sorted by time', () => {
  const plan = [{ id: 's1', title: 'One', keyPoints: ['k'] }, { id: 's2', title: 'Two' }, { id: 's3', title: 'Empty' }]
  const groups = groupBySection([
    m('late', { t: 50, sectionId: 's2' }),
    m('early', { t: 5, sectionId: 's2' }),
    m('first', { t: 30 }),
    m('loose', { sectionId: 'gone' }),
  ], plan)
  assert.deepEqual(groups.map((g) => [g.id, g.number, g.moments.map((x) => x.id)]), [
    ['s1', 1, ['first']],
    ['s2', 2, ['early', 'late']],
    [null, null, ['loose']],
  ])
  assert.deepEqual(groups[0].keyPoints, ['k'])
})

test('bulk actions skip what is already decided and never remove your own screenshots', () => {
  const list = [
    m('p'), m('acc', { status: 'accepted' }), m('rm', { status: 'removed' }),
    m('mine', { origin: 'user', status: 'accepted' }),
  ]
  assert.deepEqual(bulkTargets(list, 'accept').map((x) => x.id), ['p'])
  assert.deepEqual(bulkTargets(list, 'remove').map((x) => x.id), ['p', 'acc'])
})

test('next pending wraps around and redo presets append as sentences', () => {
  const list = [m('a'), m('b', { status: 'accepted' }), m('c')]
  assert.equal(nextPending(list, 'a').id, 'c')
  assert.equal(nextPending(list, 'c').id, 'a')
  assert.equal(nextPending([m('x', { status: 'removed' })], 'x'), null)
  assert.equal(appendPreset('', 'Slides only'), 'Slides only')
  assert.equal(appendPreset('Skip the intro.', 'Slides only'), 'Skip the intro. Slides only')
  assert.equal(appendPreset('Slides only', 'slides only'), 'Slides only')
})

test('numbered steps keep their numbers across code blocks and figures', () => {
  const blocks = contentToBlocks([
    '1. Sign in.', '2. Clone it:', '   ```bash', '   git clone x', '   ```', '3. Open it.', '',
    '<!-- p:m1 -->', '4. Run it.',
  ].join('\n'), { markerIds: ['p:m1'] })
  const steps = blocks.filter((b) => b.type === 'steps')
  assert.deepEqual(steps.map((b) => [b.start || 1, b.items.length]), [[1, 2], [3, 1], [4, 1]])
  assert.match(blocksToContent(steps.slice(1)), /^3\. Open it\.\n\n4\. Run it\.$/)
})
