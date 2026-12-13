import test from 'node:test'
import assert from 'node:assert/strict'

import { contentToBlocks } from './api.js'

test('HTML-comment marker anchors place figures without becoming visible text', () => {
  const marker = 'cb3409bb03bb4fa9bc75c669c873d7e4:mark-05'
  const blocks = contentToBlocks(
    `Before the figure.\n\n<!-- ${marker} -->\n\nAfter the figure.`,
    { markerIds: [marker] },
  )

  assert.deepEqual(
    blocks.map(({ type, text, momentId }) => ({ type, text, momentId })),
    [
      { type: 'p', text: 'Before the figure.', momentId: undefined },
      { type: 'anchor', text: undefined, momentId: marker },
      { type: 'p', text: 'After the figure.', momentId: undefined },
    ],
  )
})

test('stale HTML comments remain invisible', () => {
  const blocks = contentToBlocks('Visible text.\n\n<!-- stale:mark-99 -->')
  assert.equal(blocks.length, 1)
  assert.equal(blocks[0].text, 'Visible text.')
})
