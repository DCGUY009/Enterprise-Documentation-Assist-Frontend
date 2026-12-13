import test from 'node:test'
import assert from 'node:assert/strict'

import { headingAnchor, tokenizeInlineMarkdown } from './markdown.js'

test('tokenizes generated table-of-contents links and inline formatting', () => {
  assert.deepEqual(
    tokenizeInlineMarkdown('[Session Scope](#session-scope) and **risks** with *context*'),
    [
      { type: 'link', text: 'Session Scope', href: '#session-scope' },
      { type: 'text', text: ' and ' },
      { type: 'strong', text: 'risks' },
      { type: 'text', text: ' with ' },
      { type: 'emphasis', text: 'context' },
    ],
  )
})

test('uses conventional stable heading anchors', () => {
  assert.equal(
    headingAnchor('AI Adoption Landscape and Business Context'),
    'ai-adoption-landscape-and-business-context',
  )
})
