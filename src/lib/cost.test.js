import test from 'node:test'
import assert from 'node:assert/strict'
import { costByRevision, fmtTokens, fmtUsd, totalCost, workspaceCost } from './cost.js'

const bucket = (cost_usd, calls = 1, extra = {}) => ({ cost_usd, calls, unpriced_calls: 0, ...extra })

const project = (first, changes, revisions = 0, entries = []) => ({
  cost: {
    tracked: true,
    first_draft: bucket(first),
    changes: bucket(changes, revisions, { revisions }),
    total: bucket(first + changes),
    entries,
  },
})

test('formats small and large dollar amounts readably', () => {
  assert.equal(fmtUsd(0), '$0.00')
  assert.equal(fmtUsd(0.0004), '<$0.001')
  assert.equal(fmtUsd(0.0284), '$0.028')
  assert.equal(fmtUsd(0.151), '$0.15')
  assert.equal(fmtUsd(12.4), '$12.40')
  assert.equal(fmtUsd(null), '—')
  assert.equal(fmtTokens(1234), '1.2k')
  assert.equal(fmtTokens(2_500_000), '2.50M')
})

test('untracked (legacy) jobs report no cost instead of $0', () => {
  assert.equal(totalCost({ cost: { tracked: false } }), null)
  assert.equal(totalCost({}), null)
  assert.equal(totalCost(project(0.15, 0.25)), 0.4)
})

test('links costs to the revision that produced them', () => {
  const p = project(0.15, 0.25, 1, [
    { revision_id: 'r1', cost_usd: 0.1 },
    { revision_id: 'r1', cost_usd: 0.05 },
    { revision_id: null, cost_usd: 0.2 },
    { revision_id: 'r2', cost_usd: null },
  ])
  assert.deepEqual(costByRevision(p), { r1: 0.15000000000000002 })
})

test('workspace roll-up averages first drafts and revisions', () => {
  const summary = workspaceCost([project(0.2, 0.3, 3), project(0.4, 0, 0), { cost: { tracked: false } }])
  assert.equal(summary.jobs, 2)
  assert.ok(Math.abs(summary.total - 0.9) < 1e-9)
  assert.ok(Math.abs(summary.avgFirstDraft - 0.3) < 1e-9)
  assert.ok(Math.abs(summary.avgPerRevision - 0.1) < 1e-9)
})
