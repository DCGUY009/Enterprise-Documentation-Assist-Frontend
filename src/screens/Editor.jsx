import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft, Clapperboard, Download, Sparkles, MessageSquareText, History, Send,
  Info, AlertTriangle, CheckCircle2, Camera, FileText, FileType2, User, Bot,
  PartyPopper, ArrowRight, Pencil, Clock3, Circle, Coins, BookA,
} from 'lucide-react'
import { GlossaryModal, glossaryTermCount, useEstimate } from '../components/JobAids.jsx'
import { CostPanel } from '../components/CostPanel.jsx'
import { costByRevision, costOf, fmtUsd } from '../lib/cost.js'
import { Button, Badge, Modal, Spinner, Progress, useToast } from '../components/ui.jsx'
import { QUICK_ACTIONS } from '../data/mock.js'
import { useSettings } from '../lib/settings.js'
import { fmtTime, uid, relTime } from '../lib/utils.js'
import { headingAnchor, tokenizeInlineMarkdown } from '../lib/markdown.js'
import {
  BUSY_STATUSES,
  candidatesToMoments,
  changesFromProject,
  contentToBlocks,
  docFromProject,
  docToDraftPayload,
  docWordCount,
  exportProject,
  exportUrl,
  openLive,
  reviseDraft,
  saveDraft,
} from '../lib/api.js'

/* ============================================================
   Streaming reveal — flatten doc into reveal steps
   ============================================================ */
function buildFlat(doc) {
  const flat = []
  doc.sections.forEach((sec, si) => {
    flat.push({ si, title: true })
    sec.blocks.forEach((b, bi) => {
      if (b.type === 'p' || b.type === 'note') {
        const n = b.text.split(/\s+/).length
        for (let w = 7; w < n + 7; w += 7) flat.push({ si, bi, words: Math.min(w, n) })
      } else {
        flat.push({ si, bi, whole: true })
      }
    })
  })
  return flat
}

function computeVisible(doc, flat, pos) {
  const vis = doc.sections.map(() => ({ title: false, blocks: {} }))
  const end = Math.min(pos, flat.length)
  for (let i = 0; i < end; i++) {
    const s = flat[i]
    if (s.title) vis[s.si].title = true
    else vis[s.si].blocks[s.bi] = s.whole ? Infinity : Math.max(vis[s.si].blocks[s.bi] || 0, s.words)
  }
  return vis
}

/* ============================================================
   Inline Markdown (what the authoring model emits inside lines)
   ============================================================ */
function renderInline(text) {
  return tokenizeInlineMarkdown(text).map((token, i) => {
    if (token.type === 'strong') return <strong key={i}>{token.text}</strong>
    if (token.type === 'emphasis') return <em key={i}>{token.text}</em>
    if (token.type === 'code') {
      return <code key={i} style={{ background: 'var(--surface-3)', borderRadius: 4, padding: '1px 5px', fontSize: '0.92em' }}>{token.text}</code>
    }
    if (token.type === 'link') {
      const internal = token.href.startsWith('#')
      return (
        <a
          key={i}
          className="doc-inline-link"
          href={token.href}
          target={internal ? undefined : '_blank'}
          rel={internal ? undefined : 'noreferrer'}
          onClick={internal ? (event) => {
            event.preventDefault()
            document.getElementById(token.href.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' })
          } : undefined}
        >
          {token.text}
        </a>
      )
    }
    return <React.Fragment key={i}>{token.text}</React.Fragment>
  })
}

/** Serialize an edited contentEditable paragraph back to inline Markdown. */
function domToMarkdown(node) {
  return Array.from(node.childNodes).map((child) => {
    if (child.nodeType === Node.TEXT_NODE) return child.textContent
    if (child.nodeType !== Node.ELEMENT_NODE) return ''
    const tag = child.tagName.toLowerCase()
    const inner = domToMarkdown(child)
    if (tag === 'br') return ' '
    if (!inner.trim()) return inner
    if (tag === 'strong' || tag === 'b') return `**${inner}**`
    if (tag === 'em' || tag === 'i') return `*${inner}*`
    if (tag === 'code') return `\`${inner}\``
    if (tag === 'a') {
      const href = child.getAttribute('href')
      return href ? `[${inner}](${href})` : inner
    }
    return inner
  }).join('')
}

/* ============================================================
   Live writing (real-time stream from the model)
   ============================================================ */
/**
 * The model's text as it streams in, rendered with the same blocks as the
 * finished document: headings, steps, code, tables, and figures where the
 * writer anchors them. Figures it did not anchor join once the section is done,
 * so what you watch is what you get, and nothing is replayed afterwards.
 */
function LiveBody({ text, active, figureIds = [], momentById, figs, captions = {} }) {
  const blocks = contentToBlocks(String(text || ''), { markerIds: Object.keys(momentById) })
  const placed = new Set()
  const out = []
  for (const b of blocks) {
    if (b.type === 'anchor') {
      if (momentById[b.momentId] && !placed.has(b.momentId)) {
        placed.add(b.momentId)
        out.push({ type: 'figure', momentId: b.momentId })
      }
      continue
    }
    out.push(b)
  }
  if (!active) {
    for (const id of figureIds) if (momentById[id] && !placed.has(id)) out.push({ type: 'figure', momentId: id })
  }
  if (!out.length) return active ? <p className="doc-p"><span className="type-cursor" /></p> : null
  return (
    <>
      {out.map((b, i) => {
        if (b.type === 'figure') figs.n += 1
        const moment = b.momentId ? momentById[b.momentId] : null
        return (
          <Block
            // Index keys: streamed content only grows, so earlier blocks keep their identity.
            key={i}
            b={b}
            moment={moment}
            figNo={figs.n}
            caption={moment ? (captions[b.momentId] || moment.caption) : ''}
            visWords={Infinity}
            editable={false}
          />
        )
      })}
      {active && <span className="type-cursor" />}
    </>
  )
}

function GhostSection({ live, number, momentById, figureIds, figs }) {
  const liveId = live.section_id || headingAnchor(live.heading || 'new-section')
  return (
    <section id={`live-sec-${liveId}`} className="doc-sec">
      <div className="sec-flags"><span className="sec-flag ai">AI writing</span></div>
      <h2>{number != null && <span className="sec-no">{number}.</span>}{live.heading || '…'}</h2>
      <LiveBody text={live.text} active={live.isLast} figureIds={figureIds} momentById={momentById} figs={figs} />
    </section>
  )
}

/* ============================================================
   Block renderers
   ============================================================ */
function FigureBlock({ moment, figNo, caption, editable, onCaption }) {
  if (!moment) return null
  const text = caption || moment.caption || moment.title
  return (
    <figure className="doc-fig">
      <div className="fig-frame">
        {moment.thumb
          ? <img src={moment.thumb} alt={text} />
          : <div style={{ aspectRatio: '16/9', display: 'grid', placeItems: 'center', color: '#5c6b8f', fontSize: 12 }}>Screenshot unavailable</div>}
      </div>
      <figcaption className="fig-cap">
        <b>Figure {figNo}.</b>{' '}
        <span
          className={`fig-cap-text ${editable ? 'editable' : ''}`}
          contentEditable={editable}
          suppressContentEditableWarning
          spellCheck={false}
          title={editable ? 'Click to edit the caption' : undefined}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }}
          onBlur={(e) => {
            const next = e.currentTarget.innerText.replace(/\s+/g, ' ').trim()
            if (next && next !== text) onCaption?.(next)
            else e.currentTarget.innerText = text
          }}
        >{text}</span>
        <span className="fig-t"><Camera size={11} /> {fmtTime(moment.t)}</span>
      </figcaption>
    </figure>
  )
}

function Block({ b, moment, figNo, caption, onCaption, visWords, editable, onEdited, streamingCursor }) {
  if (b.type === 'p' || b.type === 'note') {
    const words = b.text.split(/\s+/)
    const partial = visWords !== Infinity && visWords < words.length
    const text = partial ? words.slice(0, visWords).join(' ') : b.text
    if (b.type === 'note') {
      return (
        <div className="reviewer-note">
          <Pencil size={13} style={{ flexShrink: 0, marginTop: 2 }} />
          <span><b>Reviewer guidance applied:</b> {renderInline(text)}{partial && streamingCursor}</span>
        </div>
      )
    }
    return (
      <p
        className="doc-p"
        contentEditable={editable && !partial}
        suppressContentEditableWarning
        spellCheck={false}
        onInput={() => onEdited?.('typing')}
        onBlur={() => onEdited?.('blur')}
        data-block={b.id}
      >
        {b.aiNew ? <span className="ai-ins">{renderInline(text)}</span> : renderInline(text)}
        {partial && streamingCursor}
      </p>
    )
  }
  if (b.type === 'h3') return <h3 style={{ fontSize: 15, fontWeight: 700, margin: '14px 0 8px' }}>{renderInline(b.text)}</h3>
  if (b.type === 'steps') {
    // Numbers come from a CSS counter; seed it so "3." after a code block stays 3.
    const seeded = b.start > 1 ? { counterReset: `step ${b.start - 1}` } : undefined
    return <ol className="doc-steps" start={b.start || undefined} style={seeded}>{b.items.map((it, i) => <li key={i}>{renderInline(it)}</li>)}</ol>
  }
  if (b.type === 'bullets') return <ul style={{ margin: '2px 0 15px', paddingLeft: 22 }}>{b.items.map((it, i) => <li key={i} className="doc-p" style={{ marginBottom: 7 }}>{renderInline(it)}</li>)}</ul>
  if (b.type === 'table') {
    return (
      <div style={{ overflowX: 'auto', margin: '2px 0 15px' }}>
        <table className="doc-table">
          {b.head && (
            <thead><tr>{b.head.map((h, i) => <th key={i}>{renderInline(h)}</th>)}</tr></thead>
          )}
          <tbody>
            {b.rows.map((r, i) => (
              <tr key={i}>{r.map((c, j) => <td key={j} style={j === 0 ? { fontWeight: 600 } : null}>{renderInline(c)}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }
  if (b.type === 'code') {
    return (
      <pre style={{ background: 'var(--surface-3)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 12px', fontSize: 12, overflowX: 'auto', margin: '2px 0 15px' }}>
        <code>{b.lines.join('\n')}</code>
      </pre>
    )
  }
  if (b.type === 'figure') return <FigureBlock moment={moment} figNo={figNo} caption={caption} editable={editable} onCaption={onCaption} />
  return null
}

/* ============================================================
   Editor screen — server-backed draft
   ============================================================ */
export function EditorScreen({ job, project, merged, chat, setChat, onAccept, onBack, onRevisit }) {
  const toast = useToast()
  const { profile } = useSettings()
  const status = project.status
  const busy = BUSY_STATUSES.has(status)
  const generating = status === 'drafting'

  const moments = useMemo(() => candidatesToMoments(project), [project])
  const momentById = useMemo(() => Object.fromEntries(moments.map((m) => [m.id, m])), [moments])
  const changes = useMemo(() => changesFromProject(project), [project])
  const cost = costOf(project)
  const revisionCost = useMemo(() => costByRevision(project), [project])
  const estimate = useEstimate(project)
  const [glossaryOpen, setGlossaryOpen] = useState(false)
  const glossaryCount = glossaryTermCount(project.glossary)
  const templateNames = useMemo(() => ({ [project.template]: job.templateName }), [project.template, job.templateName])

  /* ---------- local editable doc, synced from the server draft ---------- */
  const [doc, setDoc] = useState(() => docFromProject(project, { templateNames }))
  const docRef = useRef(doc)
  docRef.current = doc
  const [dirty, setDirty] = useState(false)
  const dirtyRef = useRef(false)
  const editSeq = useRef(0)
  const [saving, setSaving] = useState(false)
  const saveTimer = useRef(null)

  const serverDraftKey = `${project.updated_at}|${project.revision_history?.length || 0}|${!!project.draft}`
  useEffect(() => {
    if (dirtyRef.current) return // never clobber unsaved local edits
    setDoc(docFromProject(project, { templateNames }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverDraftKey])

  const markDirty = () => {
    editSeq.current += 1
    dirtyRef.current = true
    setDirty(true)
    clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => { void saveNow() }, 1500)
  }

  const saveNow = async () => {
    const current = docRef.current
    if (!current || !dirtyRef.current || generating) return false
    const seqAtStart = editSeq.current
    setSaving(true)
    try {
      const updated = await saveDraft(project.id, docToDraftPayload(current))
      if (editSeq.current === seqAtStart) {
        dirtyRef.current = false
        setDirty(false)
      }
      onAccept(updated)
      return true
    } catch (e) {
      toast(`Could not save the document: ${e.message}`, 'warn')
      return false
    } finally {
      setSaving(false)
    }
  }

  /* ---------- streaming reveal (first generation watched live) ---------- */
  const [streaming, setStreaming] = useState(false)
  const streamPending = useRef(generating && !project.draft)
  const [pos, setPos] = useState(0)
  const prevStatus = useRef(status)
  const awaitingRevision = useRef(false)
  const [typing, setTyping] = useState(false)
  const scrollRef = useRef(null)

  /* ---------- revision visibility: what the agent touched, highlighted ---------- */
  const preRevision = useRef(null) // { sections: {id: content} } captured when a revision starts
  const [pendingInstruction, setPendingInstruction] = useState(null)
  const [aiChange, setAiChange] = useState(null) // { ids: string[] } — sections the last revision touched
  const [aiFlash, setAiFlash] = useState(false)
  const [reveal, setReveal] = useState(null) // { ids: string[], pos } — fallback type-in when no live stream ran

  /* ---------- real-time stream of the model writing (SSE) ---------- */
  const [liveDoc, setLiveDoc] = useState(null) // latest {title, sections:[{section_id, heading, text, insert_after}]}
  const liveSaw = useRef(false)
  useEffect(() => {
    if (!generating) {
      setLiveDoc(null)
      return
    }
    liveSaw.current = false
    const close = openLive(project.id, (event) => {
      if (event.type === 'writing') {
        liveSaw.current = true
        setLiveDoc(event)
      }
    })
    return close
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [generating, project.id])

  // Follow the active revision in the document itself. The latest streaming
  // cursor is more useful than leaving the reviewer at their previous scroll
  // position while the copilot edits another section.
  useEffect(() => {
    if (!generating || !liveDoc?.sections?.length) return
    const active = liveDoc.sections[liveDoc.sections.length - 1]
    const liveId = active.section_id || headingAnchor(active.heading || 'new-section')
    const target = document.getElementById(`sec-${active.section_id}`)
      || document.getElementById(`live-sec-${liveId}`)
    if (!target) return
    const frame = requestAnimationFrame(() => {
      const cursor = target.querySelector('.type-cursor')
      ;(cursor || target).scrollIntoView({ behavior: 'smooth', block: 'center' })
    })
    return () => cancelAnimationFrame(frame)
  }, [generating, liveDoc])

  const applyRevisionDiff = () => {
    const before = preRevision.current?.sections
    if (!before || !project.draft?.sections) return []
    const normalize = (t) => String(t || '').replace(/\s+/g, ' ').trim()
    const changed = project.draft.sections.filter(
      (s) => normalize(before[String(s.section_id)]) !== normalize(s.content),
    )
    const changedIds = changed.map((s) => String(s.section_id))
    if (!changedIds.length) return []
    setAiChange({ ids: changedIds })
    setAiFlash(true)
    setTimeout(() => setAiFlash(false), 3200)
    // Mark paragraphs that did not exist before so the insertion itself is visible.
    setDoc((current) => {
      if (!current) return current
      return {
        ...current,
        sections: current.sections.map((sec) => {
          if (!changedIds.includes(sec.id)) return sec
          const old = normalize(before[sec.id])
          return {
            ...sec,
            blocks: sec.blocks.map((b) =>
              (b.type === 'p' || b.type === 'h3') && b.text && !old.includes(normalize(b.text))
                ? { ...b, aiNew: true }
                : b),
          }
        }),
      }
    })
    // If the SSE stream already showed the writing live, don't replay it —
    // just flag and scroll. The type-in reveal is the fallback path.
    if (!liveSaw.current) setReveal({ ids: changedIds, pos: 0 })
    setTimeout(() => {
      document.getElementById(`sec-${changedIds[0]}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 250)
    return changed.map((s) => s.heading || s.section_id)
  }

  useEffect(() => {
    const prev = prevStatus.current
    prevStatus.current = status
    if (prev === 'drafting' && status !== 'drafting') {
      if (awaitingRevision.current) {
        awaitingRevision.current = false
        setTyping(false)
        setPendingInstruction(null)
        const failedRevision = !!project.error
        const changedTitles = failedRevision ? [] : applyRevisionDiff()
        const history = project.revision_history || []
        const last = history[history.length - 1]
        const whereText = changedTitles.length
          ? ` I edited ${changedTitles.length === 1 ? 'the section' : `${changedTitles.length} sections`} “${changedTitles.slice(0, 3).join('”, “')}”${changedTitles.length > 3 ? '…' : ''} — jump there to see the highlighted changes.`
          : ' Everything else stayed as you left it.'
        setChat((c) => [...c, {
          id: uid('m'),
          role: 'agent',
          text: failedRevision
            ? `I couldn't apply that change: ${project.error}`
            : `Done — ${last?.summary || 'the draft was updated.'}${whereText}`,
        }])
        if (!failedRevision) toast('Revision applied — changed sections are highlighted.', 'success')
      } else if (streamPending.current && project.draft) {
        streamPending.current = false
        if (liveSaw.current) {
          // The document was already written live; showing it typed out again
          // would make the reviewer watch the same draft twice.
          announceDraft(docFromProject(project, { templateNames }))
        } else {
          // No live stream reached us (provider without streaming, reconnect):
          // reveal the finished draft once instead.
          setPos(0)
          setStreaming(true)
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, serverDraftKey])

  function announceDraft(finished) {
    if (chat.length || !finished) return
    const figs = moments.filter((m) => m.status === 'accepted').length
    setChat(() => [{
      id: uid('m'), role: 'agent',
      text: `Draft ready — ${docWordCount(finished).toLocaleString()} words and ${figs} reviewed figure${figs === 1 ? '' : 's'} across ${finished.sections.length} sections. Read it through: edit any paragraph or figure caption inline, ask me for changes here, or hit “Revisit moments” if a screenshot needs swapping.`,
    }])
  }

  const flat = useMemo(() => (doc && streaming ? buildFlat(doc) : []), [doc, streaming])
  useEffect(() => {
    if (!streaming || !doc) return
    if (pos >= flat.length) {
      setStreaming(false)
      announceDraft(doc)
      return
    }
    const iv = setInterval(() => setPos((p) => p + 2), 90)
    return () => clearInterval(iv)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [streaming, doc, pos >= flat.length])

  useEffect(() => {
    if (streaming && scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight
  }, [pos, streaming])

  const visible = useMemo(() => (doc && streaming ? computeVisible(doc, flat, pos) : null), [doc, flat, pos, streaming])
  const writingSection = useMemo(() => {
    if (!visible || !doc) return null
    for (let i = doc.sections.length - 1; i >= 0; i--) if (visible[i].title) return doc.sections[i].title
    return doc.sections[0]?.title
  }, [visible, doc])

  /* ---------- scoped reveal of revised sections ---------- */
  const revealFlat = useMemo(() => {
    if (!doc || !reveal) return []
    const targets = new Set(reveal.ids)
    const out = []
    doc.sections.forEach((sec, si) => {
      if (!targets.has(sec.id)) return
      sec.blocks.forEach((b, bi) => {
        if (b.type === 'p' || b.type === 'note') {
          const n = b.text.split(/\s+/).length
          for (let w = 7; w < n + 7; w += 7) out.push({ si, bi, words: Math.min(w, n) })
        } else {
          out.push({ si, bi, whole: true })
        }
      })
    })
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, reveal?.ids])

  useEffect(() => {
    if (!reveal) return
    if (revealFlat.length && reveal.pos >= revealFlat.length) {
      const t = setTimeout(() => setReveal(null), 350)
      return () => clearTimeout(t)
    }
    if (!revealFlat.length) return
    const iv = setInterval(() => setReveal((r) => (r ? { ...r, pos: r.pos + 2 } : r)), 90)
    return () => clearInterval(iv)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!reveal, revealFlat.length, reveal ? reveal.pos >= revealFlat.length : true])

  const revealVisible = useMemo(() => {
    if (!doc || !reveal) return null
    const vis = doc.sections.map(() => ({ blocks: {} }))
    const end = Math.min(reveal.pos, revealFlat.length)
    for (let i = 0; i < end; i++) {
      const s = revealFlat[i]
      vis[s.si].blocks[s.bi] = s.whole ? Infinity : Math.max(vis[s.si].blocks[s.bi] || 0, s.words)
    }
    return vis
  }, [doc, reveal, revealFlat])

  /* ---------- inline edits (sync contentEditable DOM -> doc state) ---------- */
  const editTimers = useRef({})
  const onEdited = (sec) => (kind) => {
    if (kind === 'typing') {
      clearTimeout(editTimers.current[sec.id])
      editTimers.current[sec.id] = setTimeout(() => { /* debounce marker only */ }, 400)
    }
    if (kind === 'blur') {
      setDoc((prev) => {
        if (!prev) return prev
        let changed = false
        const next = {
          ...prev,
          sections: prev.sections.map((s) => {
            if (s.id !== sec.id) return s
            return {
              ...s,
              blocks: s.blocks.map((b) => {
                if (b.type !== 'p') return b
                const el = document.querySelector(`[data-block="${b.id}"]`)
                if (!el) return b
                // Serialize back to Markdown so bold/code formatting survives edits.
                const text = domToMarkdown(el).replace(/\s+/g, ' ').trim()
                if (text !== b.text) { changed = true; return { ...b, text } }
                return b
              }),
            }
          }),
        }
        if (changed) { queueMicrotask(markDirty) }
        return changed ? next : prev
      })
    }
  }

  const onCaptionEdited = (sectionId, momentId, text) => {
    setDoc((prev) => (prev ? {
      ...prev,
      sections: prev.sections.map((s) => (s.id === sectionId
        ? { ...s, figureCaptions: { ...(s.figureCaptions || {}), [momentId]: text } }
        : s)),
    } : prev))
    markDirty()
  }

  const onTitleChange = (value) => {
    setDoc((prev) => (prev ? { ...prev, title: value } : prev))
    markDirty()
  }

  const onSubtitleBlur = (e) => {
    const text = e.currentTarget.innerText.replace(/\s+/g, ' ').trim()
    setDoc((prev) => {
      if (!prev || prev.subtitle === text) return prev
      queueMicrotask(markDirty)
      return { ...prev, subtitle: text }
    })
  }

  /* ---------- copilot chat -> real backend revisions ---------- */
  const chatEndRef = useRef(null)
  const [input, setInput] = useState('')
  const [tab, setTab] = useState('chat')
  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [chat.length, typing, tab])

  const send = async (text) => {
    if (!text.trim() || typing || streaming || busy) return
    setInput('')
    setChat((c) => [...c, { id: uid('m'), role: 'user', text }])
    setTyping(true)
    try {
      if (dirtyRef.current) {
        const ok = await saveNow()
        if (!ok) { setTyping(false); return }
      }
      // Snapshot the current sections so the applied change can be diffed & highlighted.
      preRevision.current = {
        sections: Object.fromEntries(
          (project.draft?.sections || []).map((s) => [String(s.section_id), s.content || '']),
        ),
      }
      setAiChange(null)
      setPendingInstruction(text.trim())
      awaitingRevision.current = true
      const updated = await reviseDraft(project.id, text.trim())
      onAccept(updated) // status: drafting — polling picks up the result
    } catch (e) {
      awaitingRevision.current = false
      setTyping(false)
      setPendingInstruction(null)
      setChat((c) => [...c, { id: uid('m'), role: 'agent', text: `I couldn't start that revision: ${e.message}` }])
    }
  }

  /* ---------- export (real DOCX + PDF on the server) ---------- */
  const [exportOpen, setExportOpen] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exported, setExported] = useState(null)

  const doExport = async () => {
    setExporting(true)
    try {
      if (dirtyRef.current) {
        const ok = await saveNow()
        if (!ok) { setExporting(false); return }
      }
      const updated = await exportProject(project.id)
      onAccept(updated)
      setExportOpen(false)
      setExported({ docx: updated.docx_ready, pdf: updated.pdf_ready })
      toast('DOCX and PDF generated on the server.', 'success')
    } catch (e) {
      toast(`Export failed: ${e.message}`, 'warn')
    } finally {
      setExporting(false)
    }
  }

  /* ---------- scroll spy ---------- */
  const [activeSec, setActiveSec] = useState(null)
  const onScroll = () => {
    const el = scrollRef.current
    if (!el || !doc) return
    let current = doc.sections[0]?.id
    for (const s of doc.sections) {
      const node = document.getElementById(`sec-${s.id}`)
      if (node && node.offsetTop - 140 <= el.scrollTop) current = s.id
    }
    setActiveSec(current)
  }

  /* ---------- first generation: stream the document in as the model writes ---------- */
  const acceptedById = {}
  const figuresBySection = {}
  for (const m of moments) {
    if (m.status !== 'accepted') continue
    acceptedById[m.id] = m
    if (m.sectionId) (figuresBySection[m.sectionId] = figuresBySection[m.sectionId] || []).push(m.id)
  }
  const liveFigs = { n: 0 }
  if (!doc && generating) {
    if (liveDoc) {
      const liveSections = liveDoc.sections || []
      const current = liveSections[liveSections.length - 1]
      return (
        <div className="editor-shell">
          <div className="editor-head">
            <Button variant="ghost" size="sm" icon={ArrowLeft} onClick={onBack}>Jobs</Button>
            <div className="doc-title-input" style={{ pointerEvents: 'none' }}>{liveDoc.title || job.name}</div>
            <Badge tone="violet" dot pulse>Writing live…</Badge>
          </div>
          <div className="editor-body">
            <div className="doc-outline">
              <div className="ol-label">Outline</div>
              {liveSections.map((s, i) => (
                <button key={i} className={`ol-item ${i === liveSections.length - 1 ? 'active' : ''}`}>
                  <span className="ol-num">{i + 1}</span>
                  <span>{s.heading || '…'}</span>
                </button>
              ))}
            </div>
            <div className="doc-scroll" ref={(el) => { if (el) el.scrollTop = el.scrollHeight }}>
              <div className="generating-bar">
                <span className="gb-dot" />
                Writing “{current?.heading || '…'}” — streamed live from the model
              </div>
              <div className="doc-canvas">
                <div className="doc-page">
                  <h1>{liveDoc.title || 'Writing the document…'}</h1>
                  {liveSections.map((s, i) => (
                    <GhostSection
                      key={i}
                      live={{ ...s, isLast: i === liveSections.length - 1 }}
                      number={i + 1}
                      momentById={acceptedById}
                      figureIds={figuresBySection[s.section_id] || []}
                      figs={liveFigs}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )
    }
    return (
      <div className="content" style={{ height: '100%' }}>
        <div className="analyze-wrap">
          <div className="card analyze-card">
            <div className="analyze-head">
              <div className="ai-orb"><Sparkles size={19} strokeWidth={2.1} /></div>
              <div>
                <div className="analyze-title">Authoring the document…</div>
                <div className="analyze-sub">{job.name} — the document streams in here the moment the model starts writing.</div>
              </div>
            </div>
            <Progress value={20} style={{ marginTop: 16 }} />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 16 }}>
              <span style={{ fontSize: 12, color: 'var(--text-3)' }}>Reading the transcript and your reviewed markers…</span>
              <Button variant="ghost" size="sm" onClick={onBack}>Run in background</Button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  if (!doc) {
    return (
      <div className="content" style={{ height: '100%' }}>
        <div className="analyze-wrap">
          <div className="card analyze-card" style={{ textAlign: 'center' }}>
            <div className="analyze-title" style={{ marginBottom: 6 }}>No draft yet</div>
            <div className="analyze-sub" style={{ marginBottom: 16 }}>
              {project.error ? `The last authoring run failed: ${project.error}` : 'Review the proposed moments first, then generate the documentation.'}
            </div>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
              <Button variant="ghost" onClick={onBack}>Back to jobs</Button>
              <Button variant="primary" icon={Clapperboard} onClick={onRevisit}>Go to moment review</Button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  /* ---------- success view after export ---------- */
  if (exported) {
    const words = docWordCount(doc)
    const figs = moments.filter((m) => m.status === 'accepted').length
    return (
      <div className="content" style={{ height: '100%' }}>
        <div className="success-wrap">
          <div className="card success-card">
            <div className="success-ic"><PartyPopper size={28} strokeWidth={1.9} /></div>
            <div className="success-title">Documentation exported</div>
            <div className="success-sub">
              <b>{job.name}</b> is complete. The server generated Word and PDF files with every reviewed screenshot embedded.
            </div>
            {[{ fmt: 'docx', ready: exported.docx, label: 'Microsoft Word (.docx)', icon: FileText, color: 'var(--blue)', bg: 'var(--blue-tint)' },
              { fmt: 'pdf', ready: exported.pdf, label: 'PDF', icon: FileType2, color: 'var(--red)', bg: 'var(--red-tint)' }].map(({ fmt, ready, label, icon: Icon, color, bg }) => (
              ready ? (
                <div className="dl-file-card" key={fmt}>
                  <span className="fc-ic" style={{ background: bg, color, width: 38, height: 38, borderRadius: 9, display: 'grid', placeItems: 'center' }}>
                    <Icon size={17} />
                  </span>
                  <div style={{ minWidth: 0, flex: 1, textAlign: 'left' }}>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>{label}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-3)' }}>documentation.{fmt}</div>
                  </div>
                  <a className="btn btn-secondary btn-sm" href={exportUrl(project.id, fmt)}><Download size={14} /> Download</a>
                </div>
              ) : null
            ))}
            <div className="success-stats">
              <div><div className="v">{words.toLocaleString()}</div><div className="k">words written</div></div>
              <div><div className="v">{figs}</div><div className="k">reviewed figures</div></div>
              <div><div className="v">{doc.sections.length}</div><div className="k">document sections</div></div>
            </div>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
              <Button variant="ghost" onClick={() => setExported(null)}>Keep editing</Button>
              <Button variant="primary" size="lg" onClick={onBack}>Back to jobs <ArrowRight size={15} /></Button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  const words = docWordCount(doc)
  let figCounter = 0
  const editableNow = !streaming && !generating && !busy && !reveal

  /* Live overlay while a revision streams: existing sections being rewritten
     show the growing text in place; brand-new sections appear as ghosts at
     the position their insert_after hint targets. */
  const liveById = {}
  const liveGhosts = { start: [], end: [] }
  if (generating && liveDoc && doc) {
    const docIds = new Set(doc.sections.map((s) => s.id))
    const list = liveDoc.sections || []
    list.forEach((ls, i) => {
      const entry = { ...ls, isLast: i === list.length - 1 }
      if (ls.section_id && docIds.has(ls.section_id)) {
        liveById[ls.section_id] = entry
      } else {
        const anchor = ls.insert_after === 'start'
          ? 'start'
          : (ls.insert_after && docIds.has(ls.insert_after) ? ls.insert_after : 'end')
        ;(liveGhosts[anchor] = liveGhosts[anchor] || []).push(entry)
      }
    })
  }
  const liveHeading = liveDoc?.sections?.length
    ? liveDoc.sections[liveDoc.sections.length - 1].heading
    : null

  return (
    <div className="editor-shell">
      <div className="editor-head">
        <Button variant="ghost" size="sm" icon={ArrowLeft} onClick={onBack}>Jobs</Button>
        <Button variant="secondary" size="sm" icon={Clapperboard} onClick={onRevisit} disabled={streaming || generating}>Revisit moments</Button>
        <input
          className="doc-title-input"
          value={doc.title}
          onChange={(e) => onTitleChange(e.target.value)}
          disabled={!editableNow}
        />
        {generating
          ? <Badge tone="violet" dot pulse>Generating…</Badge>
          : streaming
            ? <Badge tone="violet" dot pulse>Writing…</Badge>
            : status === 'complete'
              ? <Badge tone="green" dot>Completed</Badge>
              : <Badge tone="blue" dot>Draft — review me</Badge>}
        <span className="eh-meta">
          {dirty
            ? <><Circle size={9} style={{ color: 'var(--amber)' }} fill="currentColor" /> {saving ? 'saving…' : 'unsaved edits'}</>
            : <><Clock3 size={11} /> saved to server</>}
          {' '}· {words.toLocaleString()} words · ~{Math.max(1, Math.round(words / 220))} min read
        </span>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 9, alignItems: 'center' }}>
          {cost && (
            <button
              className="cost-chip"
              title={`First draft ${fmtUsd(cost.first_draft.cost_usd)} · changes ${fmtUsd(cost.changes.cost_usd)}`}
              onClick={() => setTab(tab === 'cost' ? 'chat' : 'cost')}
            >
              <Coins size={12} /> {fmtUsd(cost.total.cost_usd)}
            </button>
          )}
          <Button variant="ghost" size="sm" icon={BookA} onClick={() => setGlossaryOpen(true)} title="Names the transcript gets wrong; used by every AI change">
            Glossary{glossaryCount ? ` (${glossaryCount})` : ''}
          </Button>
          <Button variant="secondary" size="sm" icon={History} onClick={() => setTab(tab === 'changes' ? 'chat' : 'changes')}>
            Changes {changes.length > 0 && <span className="cnt" style={{ fontSize: 10.5, background: 'var(--surface-3)', borderRadius: 99, padding: '0 6px' }}>{changes.length}</span>}
          </Button>
          <Button variant="primary" icon={Download} disabled={streaming || generating || busy} onClick={() => setExportOpen(true)}>Export</Button>
        </div>
      </div>

      <div className="editor-body">
        <div className="doc-outline">
          <div className="ol-label">Outline</div>
          {doc.sections.map((s, i) => {
            const shown = !streaming || (visible && visible[i]?.title)
            return (
              <button
                key={s.id}
                className={`ol-item ${activeSec === s.id ? 'active' : ''} ${shown ? '' : 'pending-w'}`}
                onClick={() => shown && document.getElementById(`sec-${s.id}`)?.scrollIntoView({ behavior: 'smooth' })}
              >
                <span className="ol-num">{i + 1}</span>
                <span>{s.title}</span>
              </button>
            )
          })}
        </div>

        <div className="doc-scroll" ref={scrollRef} onScroll={onScroll}>
          {streaming && (
            <div className="generating-bar">
              <span className="gb-dot" />
              Writing “{writingSection || '…'}” — grounded in the transcript & your reviewed moments
              <button onClick={() => setPos(flat.length)}>Skip animation</button>
            </div>
          )}
          {generating && !streaming && (
            <div className="generating-bar">
              <span className="gb-dot" />
              {liveHeading
                ? <>Writing “{liveHeading}” — streamed live from the model</>
                : pendingInstruction
                  ? <>Applying “{pendingInstruction.slice(0, 90)}{pendingInstruction.length > 90 ? '…' : ''}” — the writing streams in below as it happens</>
                  : 'The agent is updating the document on the server — editing unlocks when it finishes'}
            </div>
          )}
          {reveal && !streaming && !generating && (
            <div className="generating-bar">
              <span className="gb-dot" />
              Writing the agent's changes into the document — the updated sections carry an “AI change” flag
              <button onClick={() => setReveal((r) => (r ? { ...r, pos: revealFlat.length } : r))}>Skip animation</button>
            </div>
          )}
          {!streaming && !generating && status !== 'complete' && (
            <div className="draft-banner">
              <div className="draft-banner-inner">
                <Sparkles size={16} style={{ color: 'var(--violet)', flexShrink: 0 }} />
                <span><b>Draft generated — you're the editor now.</b> Click any paragraph to edit it (saves automatically), ask the copilot for changes, or revisit moments to swap screenshots. Then export.</span>
              </div>
            </div>
          )}

          <div className="doc-canvas">
            <div className="doc-page">
              <h1>{doc.title}</h1>
              <p
                className="doc-subtitle"
                contentEditable={editableNow}
                suppressContentEditableWarning
                spellCheck={false}
                onBlur={onSubtitleBlur}
              >{doc.subtitle}</p>
              <div className="doc-meta-grid">
                {doc.meta.map((m) => <div key={m.k}><div className="k">{m.k}</div><div className="v">{m.v}</div></div>)}
              </div>

              {liveGhosts.start.map((ghost, gi) => (
                <GhostSection key={`ghost-start-${gi}`} live={ghost} momentById={acceptedById} figs={liveFigs} />
              ))}
              {doc.sections.map((sec, si) => {
                const vis = visible?.[si]
                if (streaming && !vis?.title) return null
                const aiTouched = !streaming && aiChange?.ids?.includes(sec.id)
                const revealingSec = !streaming && !!reveal?.ids?.includes(sec.id)
                const liveSec = liveById[sec.id]
                return (
                  <React.Fragment key={sec.id}>
                    <section id={`sec-${sec.id}`} className={`doc-sec ${(liveSec || (aiFlash && aiTouched && !reveal)) ? 'hl' : ''}`}>
                      <span id={headingAnchor(liveSec?.heading || sec.title)} className="doc-heading-anchor" aria-hidden="true" />
                      {(aiTouched || liveSec) && (
                        <div className="sec-flags"><span className="sec-flag ai">{liveSec ? 'AI writing' : 'AI change'}</span></div>
                      )}
                      <h2><span className="sec-no">{si + 1}.</span>{liveSec?.heading || sec.title}</h2>
                      {liveSec ? (
                        <LiveBody
                          text={liveSec.text}
                          active={liveSec.isLast}
                          figureIds={sec.markerIds}
                          momentById={acceptedById}
                          figs={liveFigs}
                          captions={sec.figureCaptions}
                        />
                      ) : sec.blocks.map((b, bi) => {
                        let w = Infinity
                        if (streaming) w = vis.blocks[bi] ?? null
                        else if (revealingSec) w = revealVisible?.[si]?.blocks[bi] ?? null
                        if ((streaming || revealingSec) && w == null) return null
                        if (b.type === 'figure') figCounter += 1
                        const figMoment = b.momentId ? momentById[b.momentId] : null
                        return (
                          <Block
                            key={b.id}
                            b={b}
                            moment={figMoment}
                            figNo={figCounter}
                            caption={b.type === 'figure' && figMoment ? (sec.figureCaptions?.[b.momentId] || figMoment.caption) : undefined}
                            onCaption={(text) => onCaptionEdited(sec.id, b.momentId, text)}
                            visWords={w ?? Infinity}
                            editable={editableNow}
                            onEdited={onEdited(sec)}
                            streamingCursor={<span className="type-cursor" />}
                          />
                        )
                      })}
                    </section>
                    {(liveGhosts[sec.id] || []).map((ghost, gi) => (
                      <GhostSection key={`ghost-${sec.id}-${gi}`} live={ghost} momentById={acceptedById} figs={liveFigs} />
                    ))}
                  </React.Fragment>
                )
              })}
              {liveGhosts.end.map((ghost, gi) => (
                <GhostSection key={`ghost-end-${gi}`} live={ghost} momentById={acceptedById} figs={liveFigs} />
              ))}
            </div>
          </div>
        </div>

        <div className="editor-rail">
          <div className="panel-tabs">
            <button className={`panel-tab ${tab === 'chat' ? 'active' : ''}`} onClick={() => setTab('chat')}>
              <MessageSquareText size={14} /> Copilot
            </button>
            <button className={`panel-tab ${tab === 'changes' ? 'active' : ''}`} onClick={() => setTab('changes')}>
              <History size={14} /> Changes <span className="cnt">{changes.length}</span>
            </button>
            <button className={`panel-tab ${tab === 'cost' ? 'active' : ''}`} onClick={() => setTab('cost')}>
              <Coins size={14} /> Cost
            </button>
          </div>

          {tab === 'chat' && (
            <>
              <div className="chat-scroll">
                {chat.length === 0 && (
                  <div style={{ fontSize: 12.5, color: 'var(--text-3)', textAlign: 'center', padding: '30px 16px', lineHeight: 1.6 }}>
                    {streaming || generating
                      ? 'The agent is writing — chat unlocks when the draft is ready.'
                      : 'Ask for a change and the agent revises the saved draft — scoped to the affected sections.'}
                  </div>
                )}
                {chat.map((m) => (
                  <div key={m.id} className={`chat-msg ${m.role}`}>
                    <span className="cm-avatar">{m.role === 'agent' ? <Bot size={14} /> : <User size={13} />}</span>
                    <div className="cm-body">
                      <div className="cm-name">{m.role === 'agent' ? 'DocPilot Agent' : profile.name}</div>
                      <div className="chat-bubble">{m.text}</div>
                    </div>
                  </div>
                ))}
                {typing && (
                  <div className="chat-msg agent">
                    <span className="cm-avatar"><Bot size={14} /></span>
                    <div className="cm-body">
                      <div className="cm-name">DocPilot Agent</div>
                      <div className="chat-bubble"><span className="typing-dots"><i /><i /><i /></span></div>
                    </div>
                  </div>
                )}
                <div ref={chatEndRef} />
              </div>
              {!streaming && !generating && (
                <div className="chat-chips">
                  {QUICK_ACTIONS.map((qa) => (
                    <button key={qa.key} className="chat-chip" disabled={typing} onClick={() => send(qa.instruction)}>{qa.label}</button>
                  ))}
                </div>
              )}
              <div className="chat-input-row">
                <textarea
                  className="chat-input"
                  rows={1}
                  placeholder={streaming || generating ? 'Generating…' : 'Describe a change, e.g. "add action items"'}
                  value={input}
                  disabled={streaming || generating || typing}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input) } }}
                />
                <button className="chat-send" disabled={streaming || generating || typing || !input.trim()} onClick={() => send(input)}><Send size={15} /></button>
              </div>
              {estimate?.per_revision_usd != null && (
                <div className="chat-cost-hint">
                  <Coins size={11} /> Each change ≈ {fmtUsd(estimate.per_revision_usd)}
                  {project.budget_usd ? ` · ${fmtUsd(Math.max(0, project.budget_usd - (cost?.total.cost_usd || 0)))} left of the ${fmtUsd(project.budget_usd)} budget` : ''}
                </div>
              )}
            </>
          )}

          {tab === 'cost' && <CostPanel project={project} estimate={estimate} onAccept={onAccept} />}

          {tab === 'changes' && (
            <div className="changes-scroll">
              {changes.length === 0 && (
                <div style={{ fontSize: 12.5, color: 'var(--text-3)', textAlign: 'center', padding: '30px 16px' }}>
                  Every AI draft, AI revision and saved edit is recorded here — server-backed.
                </div>
              )}
              {changes.map((c) => (
                <div key={c.id} className="change-card">
                  <span className={`ch-ic ${c.by}`}>{c.by === 'agent' ? <Sparkles size={13} /> : <User size={13} />}</span>
                  <div style={{ minWidth: 0 }}>
                    <div className="ch-label">{c.label}</div>
                    <div className="ch-meta">
                      {c.by === 'agent' ? 'DocPilot Agent' : 'You'} · {relTime(c.ts)}
                      {revisionCost[c.id] != null && <> · <span className="ch-cost">{fmtUsd(revisionCost[c.id])}</span></>}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {glossaryOpen && (
        <GlossaryModal project={project} onClose={() => setGlossaryOpen(false)} onSaved={onAccept} />
      )}

      {exportOpen && (
        <ExportModal
          doc={doc}
          exporting={exporting}
          onClose={() => !exporting && setExportOpen(false)}
          onExport={doExport}
        />
      )}
    </div>
  )
}

/* ============================================================
   Export modal — one server run produces both DOCX and PDF
   ============================================================ */
function ExportModal({ doc, exporting, onClose, onExport }) {
  return (
    <Modal
      title="Export documentation"
      sub="The server rebuilds the document from your reviewed markers and generates Word (.docx) plus PDF via LibreOffice."
      onClose={exporting ? undefined : onClose}
      footer={!exporting && (
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon={Download} onClick={onExport}>Export DOCX + PDF</Button>
        </>
      )}
    >
      {exporting ? (
        <div style={{ padding: '18px 4px', display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'center' }}>
          <Spinner size={22} />
          <div style={{ fontSize: 13, fontWeight: 600 }}>Assembling the documents…</div>
          <div style={{ fontSize: 11.5, color: 'var(--text-3)', textAlign: 'center' }}>
            Embedding {doc.sections.length} sections and every approved screenshot, then converting to PDF. This can take a minute.
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="format-cards">
            <div className="format-card selected" style={{ cursor: 'default' }}>
              <span className="fmt-ic" style={{ background: 'var(--blue-tint)', color: 'var(--blue)' }}><FileText size={18} /></span>
              <span className="fmt-name">Microsoft Word</span>
              <span className="fmt-desc">.docx with embedded figures — ready for your documentation portal.</span>
            </div>
            <div className="format-card selected" style={{ cursor: 'default' }}>
              <span className="fmt-ic" style={{ background: 'var(--red-tint)', color: 'var(--red)' }}><FileType2 size={18} /></span>
              <span className="fmt-name">PDF</span>
              <span className="fmt-desc">Converted from the Word file on the server for pixel-stable sharing.</span>
            </div>
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-3)', display: 'flex', gap: 8, alignItems: 'flex-start' }}>
            <Info size={14} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>Unsaved edits are saved first. Timestamps and transcript evidence stay internal — they do not appear in the exported files.</span>
          </div>
        </div>
      )}
    </Modal>
  )
}
