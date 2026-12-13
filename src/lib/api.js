/**
 * Backend API client + data mappers.
 *
 * The DocPilot UI talks to the Enterprise Documentation Helper FastAPI backend
 * through the same-origin `/api/backend` prefix (proxied by Vite in dev and by
 * nginx in Docker), so no CORS or hard-coded backend hostname is required.
 *
 * Everything below the "mappers" line translates between the backend's
 * project/candidate/plan/draft vocabulary and the UI's job/moment/plan/doc one.
 */
import { uid } from './utils.js'

export const API_BASE = (import.meta.env?.VITE_API_URL ?? '/api/backend').replace(/\/+$/, '')

/** Backend statuses during which mutations are rejected and we should poll. */
export const BUSY_STATUSES = new Set([
  'queued', 'planning', 'analyzing', 'extracting', 'drafting', 'exporting', 'suggesting',
])

const STATUS_TO_STAGE = {
  uploaded: 'analyzing',
  queued: 'analyzing',
  planning: 'analyzing',
  analyzing: 'analyzing',
  extracting: 'analyzing',
  plan_review: 'review',
  needs_review: 'review',
  suggesting: 'review', // redoing screenshot suggestions from the review screen
  drafting: 'generating',
  draft_review: 'draft',
  draft_ready: 'draft',
  exporting: 'exporting',
  complete: 'completed',
  failed: 'failed',
}

export function stageForStatus(status) {
  return STATUS_TO_STAGE[status] || 'review'
}

/* ============================================================
   HTTP helpers
   ============================================================ */
export async function api(path, init) {
  const response = await fetch(`${API_BASE}${path}`, init)
  if (!response.ok) {
    let detail = response.statusText
    try {
      const payload = await response.json()
      detail = payload.detail ?? detail
    } catch { /* keep status text */ }
    throw new Error(typeof detail === 'string' ? detail : JSON.stringify(detail))
  }
  return response.json()
}

export const fetchProjects = () => api('/projects')
export const fetchProject = (id) => api(`/projects/${id}`)
export const fetchTemplates = () => api('/templates')
export const fetchSystem = () => api('/system')
/** Session types (label + what the model is told to cover) and detail levels. */
export const fetchSessionTypes = () => api('/session-types')
export const analyzeProject = (id) => api(`/projects/${id}/analyze`, { method: 'POST' })
export const createDraft = (id) => api(`/projects/${id}/draft`, { method: 'POST' })
export const exportProject = (id) => api(`/projects/${id}/export`, { method: 'POST' })

export function patchCandidates(id, candidates) {
  return api(`/projects/${id}/candidates`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ candidates }),
  })
}

/** Job-level settings: { glossary?, budget_usd?, vision_triage?, crop_enabled?, detail_level?, session_type?, session_label? }. */
export function updateProject(id, patch) {
  return api(`/projects/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  })
}

/** Detect the shared screen + screen changes for a job planned before they existed. */
export const scanScreens = (id) => api(`/projects/${id}/screen-scan`, { method: 'POST' })
/** Run the optional AI screenshot check (flags meeting video / empty screens). */
export const triageScreenshots = (id) => api(`/projects/${id}/triage`, { method: 'POST' })
export const fetchEstimate = (id) => api(`/projects/${id}/estimate`)

/**
 * Replace AI screenshot suggestions with a fresh set that follows `instruction`.
 * The outline stays; screenshots you added are kept, and accepted ones too
 * unless keepAccepted is false. Runs in the background (status "suggesting").
 */
export function resuggestScreenshots(id, { instruction, keepAccepted = true, sectionIds = [] }) {
  return api(`/projects/${id}/resuggest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ instruction, keep_accepted: keepAccepted, section_ids: sectionIds }),
  })
}

/** Estimate a job before upload: transcript (optional) + recording duration. */
export function estimateNewJob({ transcript, durationSeconds, visionTriage, detailLevel }) {
  const form = new FormData()
  if (transcript) form.append('transcript', transcript)
  form.append('duration_seconds', String(durationSeconds || 0))
  form.append('vision_triage', visionTriage ? 'true' : 'false')
  form.append('detail_level', detailLevel || 'standard')
  return api('/estimate', { method: 'POST', body: form })
}

export function saveDraft(id, { title, summary, sections }) {
  return api(`/projects/${id}/draft`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, summary, sections }),
  })
}

export function reviseDraft(id, instruction) {
  return api(`/projects/${id}/draft/revise`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ instruction }),
  })
}

/**
 * Subscribe to a job's live writing progress (SSE). While the model streams
 * its output server-side, `onEvent` receives snapshots:
 *   {type:'writing', title, sections:[{section_id, heading, text, insert_after}]}
 * then a terminal {type:'done'|'failed'|'idle'|'timeout'}.
 * Returns an unsubscribe function.
 */
export function openLive(projectId, onEvent) {
  const source = new EventSource(`${API_BASE}/projects/${projectId}/live`)
  source.onmessage = (event) => {
    try {
      const parsed = JSON.parse(event.data)
      onEvent(parsed)
      if (['done', 'failed', 'idle', 'timeout'].includes(parsed.type)) source.close()
    } catch { /* malformed frame — polling remains the safety net */ }
  }
  source.onerror = () => { /* transient; EventSource retries, polling covers the rest */ }
  return () => source.close()
}

/** Absolute (API-prefixed) URL for backend-served assets and exports. */
export function apiAsset(path) {
  if (!path) return null
  if (/^(https?:|blob:|data:)/i.test(path)) return path
  return `${API_BASE}${path.startsWith('/') ? path : `/${path}`}`
}

export const exportUrl = (projectId, fileType) => apiAsset(`/projects/${projectId}/exports/${fileType}`)

/**
 * Upload a new documentation job (multipart) with real progress reporting.
 * Returns the created project.
 */
export function uploadProject({ video, transcript, template, name, purpose, audience, additionalInstructions, glossary, budgetUsd, visionTriage, sessionType, sessionLabel, detailLevel }, onProgress) {
  const form = new FormData()
  form.append('video', video)
  // No transcript = the server transcribes the audio when planning starts.
  if (transcript) form.append('transcript', transcript)
  if (glossary) form.append('glossary', glossary)
  if (budgetUsd > 0) form.append('budget_usd', String(budgetUsd))
  form.append('vision_triage', visionTriage ? 'true' : 'false')
  form.append('template', template || 'purpose_led')
  form.append('name', name || '')
  form.append('purpose', purpose || '')
  form.append('audience', audience || '')
  form.append('additional_instructions', additionalInstructions || '')
  if (sessionType) form.append('session_type', sessionType)
  if (sessionType === 'other' && sessionLabel) form.append('session_label', sessionLabel)
  form.append('detail_level', detailLevel || 'standard')

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `${API_BASE}/projects`)
    xhr.responseType = 'json'
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) onProgress((event.loaded / event.total) * 100)
    }
    xhr.onerror = () => reject(new Error('Upload failed — is the backend running?'))
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.response)
      else reject(new Error(xhr.response?.detail || `Upload failed (${xhr.status})`))
    }
    xhr.send(form)
  })
}

/* ============================================================
   Mappers: backend project -> UI job / moments / plan / doc
   ============================================================ */

/** UI moment status <-> backend candidate status. */
const CANDIDATE_TO_MOMENT_STATUS = {
  suggested: 'proposed',
  approved: 'accepted',
  approved_with_changes: 'accepted',
  removed: 'removed',
}

export function projectToJob(project, { templateNames = {}, typeOf = () => null } = {}) {
  const isVtt = /\.vtt$/i.test(project.transcript_filename || '')
  return {
    id: project.id,
    name: project.name || project.title || project.video_filename,
    // Stored on the server since session types reached the model; older jobs
    // fall back to the browser's record or the template's usual type.
    type: project.session_type || typeOf(project) || 'demo',
    typeLabel: project.session_type === 'other' ? project.session_label || null : null,
    detailLevel: project.detail_level || 'standard',
    stage: stageForStatus(project.status),
    status: project.status,
    error: project.error,
    templateId: project.template,
    templateName: templateNames[project.template] || project.template,
    intent: project.purpose || '',
    audience: project.audience || '',
    source: {
      kind: 'server',
      videoUrl: apiAsset(project.video_url),
      vttUrl: isVtt ? apiAsset(project.transcript_url) : null,
      transcriptUrl: apiAsset(project.transcript_url),
      videoName: project.video_filename,
      vttName: project.transcript_filename || '',
      autoTranscript: !project.transcript_filename || project.transcript_filename === 'transcript.vtt',
      duration: 0, // unknown server-side; the <video> element reports it
    },
    owner: null,
    createdAt: Date.parse(project.created_at || '') || Date.now(),
    updatedAt: Date.parse(project.updated_at || '') || Date.now(),
    completedAt: project.status === 'complete' ? Date.parse(project.updated_at || '') : undefined,
    docxReady: project.docx_ready,
    pdfReady: project.pdf_ready,
  }
}

export function planSectionTitles(project) {
  const titles = {}
  for (const section of project.document_plan?.sections || []) {
    titles[section.section_id] = section.title
  }
  return titles
}

export function candidatesToMoments(project) {
  const titles = planSectionTitles(project)
  return (project.candidates || []).map((c) => ({
    id: c.id,
    t: c.timestamp,
    title: c.heading,
    sectionId: c.section_id || null,
    sectionTitle: titles[c.section_id] || null,
    reason: c.decision_trace?.rationale || c.reason || '',
    visualGoal: c.decision_trace?.visual_goal || null,
    confidence: c.source === 'ai' ? c.confidence : null,
    origin: c.source === 'manual' ? 'user' : 'ai',
    // Which signal proposed an AI moment: planner | speaker_cue |
    // action_result | screen_change (null on jobs planned before coverage).
    suggestedBy: c.source === 'ai' ? (c.decision_trace?.origin || null) : null,
    signals: c.decision_trace?.signals || [],
    timingNote: c.decision_trace?.timing_note || null,
    // Optional AI screenshot check: {verdict: content|noise, noise_kind, shows}.
    triage: c.decision_trace?.triage || null,
    status: CANDIDATE_TO_MOMENT_STATUS[c.status] || 'proposed',
    serverStatus: c.status,
    feedback: c.feedback || '',
    contentBrief: c.body || '',
    caption: momentCaption({
      origin: c.source === 'manual' ? 'user' : 'ai',
      title: c.heading,
      contentBrief: c.body || '',
      triage: c.decision_trace?.triage || null,
    }),
    excerpt: c.transcript_excerpt || '',
    thumb: c.screenshot_url ? apiAsset(c.screenshot_url) : null,
  }))
}

/** Reviewer-facing labels for why the agent suggested a moment. */
export const SUGGESTION_SOURCES = {
  planner: { label: 'Document plan', short: 'Plan', tone: 'violet' },
  speaker_cue: { label: 'Speaker pointed at the screen', short: 'Speaker cue', tone: 'blue' },
  action_result: { label: 'Result of a narrated action', short: 'Action result', tone: 'indigo' },
  screen_change: { label: 'New screen the plan missed', short: 'New screen', tone: 'gray' },
  redo: { label: 'From your redo request', short: 'Redo', tone: 'green' },
}

const SPOKEN_BRIEF_RE = /^Illustrate what was on screen while the speaker said:\s*[“"]([\s\S]+?)[”"]/
const BRIEF_VERB_RE = /^(?:capture|show|illustrate|display|depict)\s+(?:the\s+)?(?:settled\s+)?/i
const BRIEF_TAIL_RE = /,?\s+(?:including|which|that|so that|so the|to help|to show|this helps|if available)\b[\s\S]*$/i

/** A capture brief ("Show the settled X; this helps…") as a short caption. */
export function captionFromBrief(brief) {
  const text = String(brief || '').replace(/\s+/g, ' ').trim()
  if (!text) return null
  const spoken = text.match(SPOKEN_BRIEF_RE)
  if (spoken) {
    let quote = spoken[1].trim()
    if (quote.length > 80) quote = `${quote.slice(0, 80).replace(/\s+\S*$/, '')}…`
    return `“${quote}”`
  }
  let clause = text.replace(BRIEF_VERB_RE, '').split(/;|\.\s|\s[—–]\s/)[0]
  clause = clause.replace(BRIEF_TAIL_RE, '').replace(/^[\s.,:]+|[\s.,:]+$/g, '')
  if (!clause) return null
  if (clause.length > 110) clause = `${clause.slice(0, 110).replace(/\s+\S*$/, '')}…`
  return clause.charAt(0).toUpperCase() + clause.slice(1)
}

/**
 * One line saying what this particular screenshot is for. AI suggestions all
 * carry their section's title, so the brief (or what the AI check saw) is
 * what tells two screenshots in the same section apart.
 */
export function momentCaption(m) {
  if (m.origin === 'user') return m.title || 'Your screenshot'
  if (m.triage?.shows) return m.triage.shows
  return captionFromBrief(m.contentBrief) || m.title || 'Suggested screenshot'
}

/** Build the PATCH /candidates payload item for one UI moment. */
export function momentToPatchItem(m) {
  let status
  if (m.status === 'removed') status = 'removed'
  else if (m.status === 'proposed') status = 'suggested'
  else if (m.serverStatus === 'approved_with_changes' || (m.feedback || '').trim()) status = 'approved_with_changes'
  else status = 'approved'
  return {
    id: m.id || null,
    section_id: m.sectionId || null,
    timestamp: m.t,
    heading: (m.title || '').trim().slice(0, 120) || 'Session screenshot',
    body: (m.contentBrief || '').trim().slice(0, 3000) || 'Reviewer-selected visual reference for this point in the session.',
    feedback: (m.feedback || '').slice(0, 3000),
    status,
  }
}

export function planFromProject(project) {
  const sections = project.document_plan?.sections || []
  return sections.map((s) => ({
    id: s.section_id,
    title: s.title,
    est: null,
    momentIds: [],
    summary: s.objective || '',
    keyPoints: (s.key_points || []).filter(Boolean),
  }))
}

/* ============================================================
   Draft (backend) <-> doc (editor blocks)
   ============================================================ */

const HTML_RE = /<\/?(?:p|div|ul|ol|li|strong|b|em|i|u|code|pre|blockquote|h[1-6]|br)\b/i

/** Strip the editor/legacy HTML subset down to plain paragraph text lines. */
function htmlToLines(content) {
  const holder = document.createElement('template')
  holder.innerHTML = content
  const lines = []
  const walk = (node, listTag, index) => {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        const text = child.textContent.replace(/\s+/g, ' ').trim()
        if (text) {
          if (lines.length && lines[lines.length - 1].open) lines[lines.length - 1].text += ` ${text}`
          else lines.push({ text, open: true })
        }
        continue
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue
      const tag = child.tagName.toLowerCase()
      if (tag === 'br') { if (lines.length) lines[lines.length - 1].open = false; continue }
      if (tag === 'li') {
        const text = child.textContent.replace(/\s+/g, ' ').trim()
        if (text) lines.push({ text: `${listTag === 'ol' ? `${index.n}.` : '-'} ${text}`, open: false })
        index.n += 1
        continue
      }
      if (tag === 'ul' || tag === 'ol') { walk(child, tag, { n: 1 }); continue }
      if (['h1', 'h2', 'h3'].includes(tag)) {
        const text = child.textContent.replace(/\s+/g, ' ').trim()
        if (text) lines.push({ text: `### ${text}`, open: false })
        continue
      }
      // p / div / blockquote / everything else: own paragraph
      const text = child.textContent.replace(/\s+/g, ' ').trim()
      if (text) lines.push({ text, open: false })
    }
  }
  walk(holder.content, null, { n: 1 })
  return lines.map((l) => l.text)
}

/** Marker anchors the authoring model writes into prose, e.g. `[proj:mark-03]`. */
const MARKER_TOKEN_RE = /\[([A-Za-z0-9][A-Za-z0-9:._-]{2,})\]/g
const MARKER_COMMENT_RE = /<!--\s*([A-Za-z0-9][A-Za-z0-9:._-]{2,})\s*-->/g
const HTML_COMMENT_RE = /<!--[^]*?-->/g
const TABLE_SEPARATOR_CELL_RE = /^:?-{2,}:?$/

const splitTableRow = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim())

function parseTable(buffered) {
  const rows = buffered.map(splitTableRow).filter((r) => r.some(Boolean))
  if (!rows.length) return null
  let head = null
  let body = rows
  if (rows.length >= 2 && rows[1].some(Boolean) && rows[1].every((c) => !c || TABLE_SEPARATOR_CELL_RE.test(c))) {
    head = rows[0]
    body = rows.slice(2)
  }
  const cols = Math.max(...(head ? [head.length] : []), ...body.map((r) => r.length), 1)
  const pad = (r) => Array.from({ length: cols }, (_, i) => r[i] ?? '')
  return { head: head ? pad(head) : null, rows: body.map(pad) }
}

/**
 * Parse the backend's Markdown-subset section content into editor blocks.
 * Paragraphs stay editable; headings/lists/code/tables render structurally.
 * Known marker anchors become {type:'anchor', momentId} placement blocks.
 */
export function contentToBlocks(content, { markerIds = [] } = {}) {
  if (!content || !content.trim()) return []
  const known = new Set(markerIds.map(String))
  let lines
  if (HTML_RE.test(content)) {
    lines = htmlToLines(content)
  } else {
    lines = content.replace(/\r\n?/g, '\n').split('\n')
  }

  const blocks = []
  let list = null // {type: 'bullets'|'steps', items: [], start}
  let code = null // {lines: []}
  let table = null // buffered raw lines
  let para = []

  const flushPara = () => {
    const text = para.join(' ').trim()
    if (text) blocks.push({ id: uid('b'), type: 'p', text })
    para = []
  }
  const flushList = () => {
    if (list && list.items.length) {
      const block = { id: uid('b'), type: list.type, items: list.items }
      // A step list interrupted by code, a figure or a note continues at its
      // own number ("3.") instead of starting over at 1.
      if (list.type === 'steps' && list.start > 1) block.start = list.start
      blocks.push(block)
    }
    list = null
  }
  const flushTable = () => {
    if (table && table.length) {
      const parsed = parseTable(table)
      if (parsed) blocks.push({ id: uid('b'), type: 'table', ...parsed })
    }
    table = null
  }

  for (const raw of lines) {
    let line = String(raw)
    if (line.trim().startsWith('```')) {
      flushPara(); flushList(); flushTable()
      if (code) { blocks.push({ id: uid('b'), type: 'code', lines: code.lines }); code = null }
      else code = { lines: [] }
      continue
    }
    if (code) { code.lines.push(line); continue }

    const trimmed = line.trim()
    if (trimmed.startsWith('|') && trimmed.endsWith('|') && (trimmed.match(/\|/g) || []).length >= 2) {
      flushPara(); flushList()
      table = table || []
      table.push(trimmed)
      continue
    }
    flushTable()

    // Marker anchors may be emitted in brackets or as invisible HTML comments.
    // Both forms place figures, but neither should ever be visible document text.
    const tokens = [
      ...[...trimmed.matchAll(MARKER_TOKEN_RE)].map((m) => m[1]),
      ...[...trimmed.matchAll(MARKER_COMMENT_RE)].map((m) => m[1]),
    ]
    const withoutAnchors = trimmed
      .replace(MARKER_TOKEN_RE, '')
      .replace(HTML_COMMENT_RE, '')
      .trim()
    if (tokens.length && !withoutAnchors) {
      flushPara(); flushList()
      for (const token of tokens) {
        if (known.has(token)) blocks.push({ id: uid('b'), type: 'anchor', momentId: token })
      }
      continue
    }
    if (tokens.some((t) => known.has(t))) {
      // Inline references inside prose: drop known tokens, keep the sentence.
      line = line.replace(MARKER_TOKEN_RE, (match, token) => (known.has(token) ? '' : match))
        .replace(MARKER_COMMENT_RE, (match, token) => (known.has(token) ? '' : match))
    }
    // Markdown renderers never display HTML comments. Match that behavior even
    // for stale or no-longer-linked marker IDs.
    line = line.replace(HTML_COMMENT_RE, '')

    const bullet = line.match(/^\s*[-*]\s+(.+)$/)
    const numbered = line.match(/^\s*(\d+)[.)]\s+(.+)$/)
    if (bullet || numbered) {
      flushPara()
      const type = bullet ? 'bullets' : 'steps'
      if (!list || list.type !== type) {
        flushList()
        list = { type, items: [], start: numbered ? Number(numbered[1]) || 1 : 1 }
      }
      list.items.push((bullet ? bullet[1] : numbered[2]).trim())
      continue
    }
    flushList()

    const heading = line.match(/^\s*#{2,4}\s+(.+)$/)
    if (heading) {
      flushPara()
      blocks.push({ id: uid('b'), type: 'h3', text: heading[1].trim() })
      continue
    }
    if (!line.trim()) { flushPara(); continue }
    para.push(line.trim())
  }
  flushPara(); flushList(); flushTable()
  if (code) blocks.push({ id: uid('b'), type: 'code', lines: code.lines })
  return blocks
}

const tableRowLine = (cells) => `| ${cells.map((c) => String(c ?? '').replace(/\|/g, '\\|')).join(' | ')} |`

/** Serialize editor blocks back to the backend's Markdown subset. */
export function blocksToContent(blocks) {
  const parts = []
  for (const b of blocks) {
    if (b.type === 'p' && b.text?.trim()) parts.push(b.text.trim())
    else if (b.type === 'h3' && b.text?.trim()) parts.push(`### ${b.text.trim()}`)
    else if (b.type === 'bullets') parts.push(b.items.map((i) => `- ${i}`).join('\n'))
    else if (b.type === 'steps') parts.push(b.items.map((i, n) => `${(b.start || 1) + n}. ${i}`).join('\n'))
    else if (b.type === 'code') parts.push('```\n' + b.lines.join('\n') + '\n```')
    else if (b.type === 'table') {
      const cols = b.head?.length || b.rows[0]?.length || 1
      const lines = []
      if (b.head) {
        lines.push(tableRowLine(b.head))
        lines.push(`|${Array.from({ length: cols }, () => '---').join('|')}|`)
      }
      for (const row of b.rows) lines.push(tableRowLine(row))
      parts.push(lines.join('\n'))
    } else if (b.type === 'figure' && b.momentId) {
      // Keep the figure anchored at this spot — the exporter places it here too.
      parts.push(`[${b.momentId}]`)
    }
    // note blocks are candidate feedback, carried outside the content
  }
  return parts.join('\n\n')
}

/**
 * Map the served backend draft into the editor's doc shape.
 * Figures come from each section's approved markers; reviewer guidance
 * (marker feedback) renders as a note under its figure.
 */
export function docFromProject(project, { templateNames = {} } = {}) {
  const draft = project.draft
  if (!draft || !Array.isArray(draft.sections)) return null
  const feedbackById = {}
  for (const c of project.candidates || []) feedbackById[c.id] = c.feedback || ''

  const sections = draft.sections.map((s, i) => {
    const markerIds = Array.isArray(s.marker_ids) ? s.marker_ids.map(String) : []
    const shotById = {}
    for (const shot of s.screenshots || []) {
      if (shot.screenshot_url && shot.candidate_id) shotById[String(shot.candidate_id)] = shot
    }
    const pushFigure = (blocks, momentId) => {
      blocks.push({ id: uid('b'), type: 'figure', momentId })
      const fb = (feedbackById[momentId] || '').trim()
      if (fb) blocks.push({ id: uid('b'), type: 'note', momentId, text: fb })
    }

    // Figures land exactly where the prose anchors them; the rest follow the text.
    const placed = new Set()
    const blocks = []
    for (const b of contentToBlocks(s.content || '', { markerIds })) {
      if (b.type === 'anchor') {
        if (shotById[b.momentId] && !placed.has(b.momentId)) {
          placed.add(b.momentId)
          pushFigure(blocks, b.momentId)
        }
        continue
      }
      blocks.push(b)
    }
    for (const shot of s.screenshots || []) {
      const id = String(shot.candidate_id || '')
      if (shot.screenshot_url && id && !placed.has(id)) pushFigure(blocks, id)
    }
    return {
      id: s.section_id || `section-${i + 1}`,
      title: s.heading || 'Section',
      markerIds,
      // Reader-facing captions by marker id, written by the agent or edited here.
      figureCaptions: s.figure_captions && typeof s.figure_captions === 'object' ? { ...s.figure_captions } : {},
      blocks,
    }
  })

  const figures = (project.candidates || []).filter(
    (c) => c.status === 'approved' || c.status === 'approved_with_changes',
  ).length

  return {
    title: draft.title || project.title || project.name,
    subtitle: draft.summary || project.summary || '',
    meta: [
      { k: 'Job', v: project.name },
      { k: 'Template', v: templateNames[project.template] || project.template },
      { k: 'Source', v: project.video_filename },
      { k: 'Figures', v: `${figures} reviewed screenshot${figures === 1 ? '' : 's'}` },
      { k: 'Sections', v: String(draft.sections.length) },
      { k: 'Generated by', v: 'AI draft · human-reviewed' },
    ],
    sections,
  }
}

/** Build the PATCH /draft payload from the editor doc. */
export function docToDraftPayload(doc) {
  return {
    title: (doc.title || 'Documentation').trim().slice(0, 300) || 'Documentation',
    summary: (doc.subtitle || '').trim().slice(0, 5000),
    sections: doc.sections.map((sec) => ({
      section_id: sec.id,
      heading: (sec.title || 'Section').trim().slice(0, 240) || 'Section',
      content: blocksToContent(sec.blocks).slice(0, 50000),
      marker_ids: sec.markerIds || [],
      figure_captions: sec.figureCaptions || {},
    })),
  }
}

export function docWordCount(doc) {
  if (!doc) return 0
  const count = (t) => (t ? String(t).trim().split(/\s+/).filter(Boolean).length : 0)
  let words = 0
  for (const sec of doc.sections) {
    words += count(sec.title)
    for (const b of sec.blocks) {
      if (b.type === 'p' || b.type === 'note' || b.type === 'h3') words += count(b.text)
      if (b.type === 'bullets' || b.type === 'steps') words += b.items.reduce((a, i) => a + count(i), 0)
      if (b.type === 'code') words += b.lines.reduce((a, l) => a + count(l), 0)
      if (b.type === 'table') {
        words += (b.head || []).reduce((a, c) => a + count(c), 0)
        words += b.rows.flat().reduce((a, c) => a + count(c), 0)
      }
    }
  }
  return words
}

/** Map server revision history to the editor's Changes tab entries. */
export function changesFromProject(project) {
  const KIND_LABEL = { ai_draft: 'agent', ai_revision: 'agent', human_edit: 'you' }
  return [...(project.revision_history || [])]
    .map((r) => ({
      id: r.id,
      by: KIND_LABEL[r.kind] || 'agent',
      label: r.summary + (r.instruction ? ` — “${r.instruction}”` : ''),
      ts: Date.parse(r.created_at || '') || Date.now(),
    }))
    .reverse()
}

/* ============================================================
   Transcript loading (for excerpts + captions)
   ============================================================ */

/** Fallback: synthesize transcript utterances from the plan's marker evidence. */
export function mergedFromPlanEvidence(project) {
  const seen = new Set()
  const out = []
  for (const marker of project.document_plan?.screenshot_markers || []) {
    for (const ev of marker.nearby_transcript || []) {
      const key = `${ev.segment_index}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ start: ev.start, end: ev.end, text: ev.speaker ? `${ev.speaker}: ${ev.text}` : ev.text })
    }
  }
  return out.sort((a, b) => a.start - b.start)
}
