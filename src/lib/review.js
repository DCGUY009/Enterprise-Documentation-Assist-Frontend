/**
 * Pure helpers for the screenshot review screen: filtering, grouping by plan
 * section, bulk-action targets and redo presets. Kept free of React so they
 * can be unit-tested with node:test.
 */
import { fmtTime } from './utils.js'

export const STATUS_FILTERS = [
  ['all', 'All'],
  ['pending', 'To review'],
  ['accepted', 'Accepted'],
  ['removed', 'Removed'],
]

export const EMPTY_VIEW = { status: 'all', query: '' }

export const isNoise = (m) => m.triage?.verdict === 'noise'

const STATUS_MATCH = {
  pending: (m) => m.status === 'proposed',
  accepted: (m) => m.status === 'accepted',
  removed: (m) => m.status === 'removed',
}

/** Counts for the status tabs. */
export function statusCounts(moments) {
  return {
    all: moments.length,
    pending: moments.filter(STATUS_MATCH.pending).length,
    accepted: moments.filter(STATUS_MATCH.accepted).length,
    removed: moments.filter(STATUS_MATCH.removed).length,
  }
}

export function matchesView(m, view) {
  const { status = 'all', query = '' } = view || {}
  if (status !== 'all' && !STATUS_MATCH[status]?.(m)) return false
  const q = query.trim().toLowerCase()
  if (q) {
    const haystack = [
      m.caption, m.title, m.contentBrief, m.reason, m.excerpt, m.sectionTitle, m.feedback,
      m.triage?.shows, fmtTime(m.t),
    ].filter(Boolean).join(' \u0001 ').toLowerCase()
    if (!q.split(/\s+/).every((word) => haystack.includes(word))) return false
  }
  return true
}

export const viewIsFiltered = (view) => !!view && (view.status !== 'all' || !!view.query.trim())

/**
 * Moments grouped under their plan sections, in plan order, each sorted by
 * time. Moments without a known section land in a trailing group.
 */
export function groupBySection(moments, plan) {
  const known = new Set(plan.map((s) => s.id))
  const groups = plan.map((section, index) => ({
    id: section.id,
    number: index + 1,
    title: section.title,
    summary: section.summary,
    keyPoints: section.keyPoints || [],
    moments: [],
  }))
  const byId = Object.fromEntries(groups.map((g) => [g.id, g]))
  const loose = { id: null, number: null, title: 'Not linked to a section', summary: '', keyPoints: [], moments: [] }
  for (const m of moments) {
    const group = m.sectionId && known.has(m.sectionId) ? byId[m.sectionId] : loose
    group.moments.push(m)
  }
  for (const g of [...groups, loose]) g.moments.sort((a, b) => a.t - b.t)
  return [...groups, loose].filter((g) => g.moments.length)
}

/** Moments a bulk action would change. Bulk removal never touches your own screenshots. */
export function bulkTargets(list, action) {
  if (action === 'accept') return list.filter((m) => m.status === 'proposed')
  if (action === 'remove') return list.filter((m) => m.origin !== 'user' && m.status !== 'removed')
  return []
}

/** The next moment still needing a decision after `id`, wrapping around. */
export function nextPending(list, id) {
  const index = list.findIndex((m) => m.id === id)
  const ordered = index === -1 ? list : [...list.slice(index + 1), ...list.slice(0, index)]
  return ordered.find((m) => m.status === 'proposed') || null
}

export const REDO_PRESETS = [
  'Fewer screenshots: only the key screens a reader needs',
  'Slides and diagrams only',
  'Every step of the hands-on demo',
  'Commands, configuration and their results',
  'Skip the introductions, small talk and Q&A',
]

/** Append a preset to the redo instruction, as its own sentence. */
export function appendPreset(text, preset) {
  const current = text.trim()
  if (!current) return preset
  if (current.toLowerCase().includes(preset.toLowerCase())) return current
  return `${current.replace(/[.\s]+$/, '')}. ${preset}`
}

export function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}
