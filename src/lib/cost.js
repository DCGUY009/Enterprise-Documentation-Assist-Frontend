/**
 * AI cost display helpers.
 *
 * The backend records the token usage the model API reports for every call and
 * prices it with the rate in force at the time (see backend/app/usage.py). It
 * serves `project.cost` = { tracked, first_draft, changes, total, entries, … }.
 */

/** "$0.15", "$0.004", "<$0.001", "$12.40" — enough precision for cheap calls. */
export function fmtUsd(value) {
  if (value == null || Number.isNaN(Number(value))) return '—'
  const n = Number(value)
  if (n === 0) return '$0.00'
  if (n < 0.001) return '<$0.001'
  if (n < 0.1) return `$${n.toFixed(3)}`
  return `$${n.toFixed(2)}`
}

/** 1234 -> "1.2k", 1234567 -> "1.23M". */
export function fmtTokens(value) {
  const n = Number(value) || 0
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`
  return String(n)
}

export function costOf(project) {
  const cost = project?.cost
  return cost && cost.tracked ? cost : null
}

/** Total job cost in USD, or null when the job predates cost tracking. */
export function totalCost(project) {
  const cost = costOf(project)
  return cost ? cost.total.cost_usd : null
}

/** True when some calls used a model with no configured rate. */
export function hasUnpriced(cost) {
  return !!cost && (cost.total?.unpriced_calls || 0) > 0
}

/** Map revision-history id -> summed cost of the calls that produced it. */
export function costByRevision(project) {
  const map = {}
  for (const entry of costOf(project)?.entries || []) {
    if (!entry.revision_id || entry.cost_usd == null) continue
    map[entry.revision_id] = (map[entry.revision_id] || 0) + entry.cost_usd
  }
  return map
}

/** Entries grouped for display: first-draft steps, then each change. */
export function costGroups(project) {
  const entries = costOf(project)?.entries || []
  return {
    firstDraft: entries.filter((e) => e.phase === 'first_draft'),
    changes: entries.filter((e) => e.phase !== 'first_draft'),
  }
}

/** Workspace roll-up across jobs (only jobs with a ledger are counted). */
export function workspaceCost(projects) {
  const tracked = projects.map(costOf).filter(Boolean)
  const drafted = tracked.filter((c) => c.first_draft.calls > 0)
  const sum = (list, pick) => list.reduce((a, c) => a + (pick(c) || 0), 0)
  const total = sum(tracked, (c) => c.total.cost_usd)
  const firstDraftTotal = sum(drafted, (c) => c.first_draft.cost_usd)
  const changesTotal = sum(tracked, (c) => c.changes.cost_usd)
  const revisions = sum(tracked, (c) => c.changes.revisions)
  return {
    jobs: tracked.length,
    total,
    avgFirstDraft: drafted.length ? firstDraftTotal / drafted.length : null,
    changesTotal,
    revisions,
    avgPerRevision: revisions ? changesTotal / revisions : null,
  }
}
