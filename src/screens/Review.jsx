import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft, Check, X, Sparkles, Camera, AlertTriangle, ArrowRight, Crop, ScanEye, ScanSearch,
  BookA, Search, SlidersHorizontal, Maximize2, Undo2, CheckCircle2, Wand2,
} from 'lucide-react'
import { Button, Progress, Modal, Field, useToast, Spinner } from '../components/ui.jsx'
import {
  FramePicker, Menu, MenuItem, MomentCard, RedoBanner, RedoModal, SectionHeader, ShotDetail,
} from '../components/ReviewBits.jsx'
import { captureFrame } from '../lib/frames.js'
import { fmtTime } from '../lib/utils.js'
import {
  BUSY_STATUSES,
  candidatesToMoments,
  createDraft,
  momentToPatchItem,
  patchCandidates,
  planFromProject,
  resuggestScreenshots,
  scanScreens,
  triageScreenshots,
  updateProject,
} from '../lib/api.js'
import {
  EMPTY_VIEW, STATUS_FILTERS, bulkTargets, groupBySection, isNoise, matchesView, nextPending,
  plural, statusCounts, viewIsFiltered,
} from '../lib/review.js'
import { DETAIL_LEVELS } from '../data/templates.js'
import { sessionTypeLabel } from '../data/mock.js'
import { GlossaryModal, glossaryTermCount, useEstimate, useSystem } from '../components/JobAids.jsx'
import { costOf, fmtUsd } from '../lib/cost.js'

const isTypingTarget = (el) => !!el && (
  el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)
)

function AddMomentModal({ time, videoSrc, plan, defaultSectionId, busy, onAdd, onClose }) {
  const [thumb, setThumb] = useState(null)
  const [title, setTitle] = useState('')
  const [sectionId, setSectionId] = useState(defaultSectionId || 'auto')
  const [note, setNote] = useState('')

  useEffect(() => {
    let alive = true
    captureFrame(videoSrc, time, 800).then((d) => alive && setThumb(d)).catch(() => {})
    return () => { alive = false }
  }, [videoSrc, time])

  const submit = () => {
    const sec = plan.find((s) => s.id === sectionId)
    onAdd({
      t: time,
      title: title.trim() || `Screenshot at ${fmtTime(time)}`,
      sectionId: sec ? sec.id : null,
      note: note.trim(),
    })
  }

  return (
    <Modal
      title="Add your own screenshot"
      sub={`Frame at ${fmtTime(time)}. The server captures this exact frame and adds it to the document as accepted.`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon={Camera} disabled={busy} onClick={submit}>Add screenshot</Button>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="add-preview">
          {thumb ? <img src={thumb} alt="Captured frame" /> : (
            <div style={{ aspectRatio: '16/9', display: 'grid', placeItems: 'center', color: '#8b98b8' }}>
              <Spinner size={20} />
            </div>
          )}
          <span className="ap-time">{fmtTime(time)}</span>
        </div>
        <Field label="Caption" hint="what does this screenshot show?">
          <input className="input" autoFocus placeholder="e.g. Pricing model slide" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />
        </Field>
        <Field label="Section">
          <select className="select" value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
            <option value="auto">Nearest section (automatic)</option>
            {plan.map((s, i) => <option key={s.id} value={s.id}>{i + 1}. {s.title}</option>)}
          </select>
        </Field>
        <Field label="Note for the writer" hint="optional">
          <textarea className="textarea" style={{ minHeight: 64 }} placeholder="What should the document say here?" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Modal>
  )
}

export function ReviewScreen({ job, project, merged, onAccept, onBack, onGenerated }) {
  const toast = useToast()

  /* Server truth + a thin optimistic overlay (in-flight decisions, note typing). */
  const serverMoments = useMemo(() => candidatesToMoments(project), [project])
  const plan = useMemo(() => planFromProject(project), [project])
  const sectionNo = useMemo(() => Object.fromEntries(plan.map((s, i) => [s.id, i + 1])), [plan])
  const [overlay, setOverlay] = useState({}) // id -> {status?, v?, feedback?}
  const [clientThumbs, setClientThumbs] = useState({}) // id -> dataURL fallback
  const moments = useMemo(
    () => serverMoments.map((m) => ({
      ...m,
      ...(overlay[m.id] || {}),
      sectionNumber: sectionNo[m.sectionId] || null,
      thumb: m.thumb || clientThumbs[m.id] || null,
    })),
    [serverMoments, overlay, clientThumbs, sectionNo],
  )

  const [view, setView] = useState(EMPTY_VIEW)
  const [focusedId, setFocusedId] = useState(null)
  const [detailAt, setDetailAt] = useState(null) // {order, startId}
  const [lastBulk, setLastBulk] = useState(null) // {label, prev:[{id,status}]}
  const [redoFor, setRedoFor] = useState(null) // {sectionId}
  const [dismissedRedo, setDismissedRedo] = useState(null)
  const [glossaryOpen, setGlossaryOpen] = useState(false)
  const [pickFrom, setPickFrom] = useState(null) // {t, sectionId} — video frame picker
  const [addAt, setAddAt] = useState(null) // {t, sectionId}
  const [confirm, setConfirm] = useState(false)
  const [toolBusy, setToolBusy] = useState(null)
  const [savedFlash, setSavedFlash] = useState(false)
  const [generating, setGenerating] = useState(false)
  const system = useSystem()
  const estimate = useEstimate(project)
  const saveTimer = useRef(null)
  const feedbackDirty = useRef(new Set())
  const momentsRef = useRef(moments)
  momentsRef.current = moments

  const redoRunning = project.status === 'suggesting'
  const isBusy = BUSY_STATUSES.has(project.status) || generating
  const video = { src: job.source.videoUrl, vttUrl: job.source.vttUrl, duration: job.source.duration }

  /* fallback: client-side capture for markers whose server frame is missing */
  const inFlight = useRef(new Set())
  useEffect(() => {
    if (!job.source.videoUrl) return
    for (const m of moments) {
      if (m.thumb || inFlight.current.has(m.id)) continue
      inFlight.current.add(m.id)
      captureFrame(job.source.videoUrl, m.t, 800)
        .then((dataUrl) => setClientThumbs((all) => ({ ...all, [m.id]: dataUrl })))
        .catch(() => {})
        .finally(() => inFlight.current.delete(m.id))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moments.map((m) => m.id + !!m.thumb).join('|')])

  /* A finished redo replaces the suggestions: say what happened. */
  const prevStatus = useRef(project.status)
  useEffect(() => {
    const was = prevStatus.current
    prevStatus.current = project.status
    if (was !== 'suggesting' || project.status === 'suggesting') return
    const result = project.options?.resuggest
    if (result?.status === 'done') {
      toast(`New suggestions ready: ${result.added} added, ${result.replaced} replaced.`, 'success')
      setLastBulk(null)
      setDetailAt(null)
    } else if (result?.status === 'failed') {
      toast(`The redo failed: ${result.error}`, 'warn')
    }
  }, [project.status]) // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- persistence: one save at a time, each from the latest state ---------- */
  const patchAll = async (nextMoments) => {
    const updated = await patchCandidates(project.id, nextMoments.map(momentToPatchItem))
    onAccept(updated)
    return updated
  }
  const saveChain = useRef(Promise.resolve())
  const [pendingSaves, setPendingSaves] = useState(0)
  const saving = pendingSaves > 0
  const queueSave = (transform = (list) => list) => {
    setPendingSaves((n) => n + 1)
    const run = saveChain.current.then(() => patchAll(transform(momentsRef.current)))
    saveChain.current = run.catch(() => {})
    return run.finally(() => setPendingSaves((n) => n - 1))
  }

  /* Optimistic statuses, versioned so an older save can't clear a newer decision. */
  const overlayVersion = useRef(0)
  const applyStatuses = (statusById) => {
    const v = ++overlayVersion.current
    setOverlay((o) => {
      const next = { ...o }
      for (const [id, status] of statusById) next[id] = { ...(next[id] || {}), status, v }
      return next
    })
    return queueSave((list) => list.map((m) => (statusById.has(m.id) ? { ...m, status: statusById.get(m.id) } : m)))
      .finally(() => setOverlay((o) => {
        let changed = false
        const next = { ...o }
        for (const id of statusById.keys()) {
          if (next[id]?.v !== v) continue
          const { status: _status, v: _v, ...rest } = next[id]
          if (Object.keys(rest).length) next[id] = rest
          else delete next[id]
          changed = true
        }
        return changed ? next : o
      }))
  }

  const decide = (id, status) => {
    if (isBusy) return
    setLastBulk(null)
    applyStatuses(new Map([[id, status]]))
      .catch((e) => toast(`Could not save the decision: ${e.message}`, 'warn'))
  }

  const runBulk = (action, list) => {
    if (isBusy) return
    const targets = bulkTargets(list || visible, action)
    if (!targets.length) return
    const status = action === 'accept' ? 'accepted' : 'removed'
    const prev = targets.map((m) => ({ id: m.id, status: m.status }))
    applyStatuses(new Map(targets.map((m) => [m.id, status])))
      .then(() => setLastBulk({ label: `${action === 'accept' ? 'Accepted' : 'Removed'} ${targets.length}`, prev }))
      .catch((e) => toast(`Could not update ${targets.length} screenshots: ${e.message}`, 'warn'))
  }

  const undoBulk = () => {
    if (!lastBulk || isBusy) return
    const restore = new Map(lastBulk.prev.map((p) => [p.id, p.status]))
    setLastBulk(null)
    applyStatuses(restore).catch((e) => toast(`Could not undo: ${e.message}`, 'warn'))
  }

  const onFeedback = (id, text) => {
    setOverlay((o) => ({ ...o, [id]: { ...(o[id] || {}), feedback: text } }))
    feedbackDirty.current.add(id)
    clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(flushFeedback, 900)
  }

  const flushFeedback = async () => {
    if (!feedbackDirty.current.size || isBusy) return
    feedbackDirty.current = new Set()
    try {
      await queueSave()
      setSavedFlash(true)
      setTimeout(() => setSavedFlash(false), 1800)
    } catch (e) {
      toast(`Could not save the note: ${e.message}`, 'warn')
    }
  }

  const addMoment = async ({ t, title, sectionId, note }) => {
    setAddAt(null)
    try {
      const newMoment = {
        id: null, t, title, sectionId,
        contentBrief: note || 'Reviewer-selected visual reference for this point in the session.',
        feedback: note, status: 'accepted', serverStatus: null, origin: 'user',
      }
      const updated = await queueSave((list) => [...list, newMoment])
      const created = [...(updated.candidates || [])].reverse().find((c) => Math.abs(c.timestamp - t) < 0.05)
      if (created) setFocusedId(created.id)
      toast('Screenshot added and accepted.', 'success')
    } catch (e) {
      toast(`Could not add the screenshot: ${e.message}`, 'warn')
    }
  }

  const retime = async (id, t) => {
    if (isBusy || t == null) return
    const target = Math.max(0, Math.round(t * 1000) / 1000)
    try {
      await queueSave((list) => list.map((m) => (m.id === id ? { ...m, t: target } : m)))
      toast(`Now using the frame at ${fmtTime(target)}.`, 'success')
    } catch (e) {
      toast(`Could not change the frame: ${e.message}`, 'warn')
    }
  }

  /* ---------- options (rarely needed, so they live in one menu) ---------- */
  const runTool = async (name, action, success) => {
    if (isBusy || saving || toolBusy) return
    setToolBusy(name)
    try {
      onAccept(await action())
      if (success) toast(success, 'success')
    } catch (e) {
      toast(e.message, 'warn')
    } finally {
      setToolBusy(null)
    }
  }
  const crop = project.crop
  const screens = project.screen_changes
  const canTriage = !!system?.features?.vision_triage
  const triaged = moments.some((m) => m.triage)
  const detail = project.detail_level || 'standard'
  const glossaryCount = glossaryTermCount(project.glossary)
  const setDetail = (level) => level !== detail && runTool(
    'detail',
    () => updateProject(project.id, { detail_level: level }),
    project.draft
      ? `${DETAIL_LEVELS[level].label} from now on. To rewrite the whole draft at this level, ask the copilot.`
      : `The document will be written at the ${DETAIL_LEVELS[level].label.toLowerCase()} level.`,
  )

  const saveAndExit = async () => {
    clearTimeout(saveTimer.current)
    if (feedbackDirty.current.size) {
      feedbackDirty.current = new Set()
      try { await queueSave() } catch { /* decisions are already saved */ }
    }
    onBack()
  }

  const submitRedo = async (body) => {
    setRedoFor(null)
    clearTimeout(saveTimer.current)
    try {
      if (feedbackDirty.current.size) { feedbackDirty.current = new Set(); await queueSave() }
      await saveChain.current
      onAccept(await resuggestScreenshots(project.id, body))
      setLastBulk(null)
    } catch (e) {
      toast(`Could not start the redo: ${e.message}`, 'warn')
    }
  }

  /* ---------- generate ---------- */
  const counts = statusCounts(moments)
  const accepted = counts.accepted
  const pending = counts.pending

  const runGenerate = async ({ skipPending }) => {
    setConfirm(false)
    setGenerating(true)
    try {
      clearTimeout(saveTimer.current)
      await queueSave((list) => (skipPending
        ? list.map((m) => (m.status === 'proposed' ? { ...m, status: 'removed' } : m))
        : list))
      onAccept(await createDraft(project.id))
      onGenerated()
    } catch (e) {
      toast(`Could not start the draft: ${e.message}`, 'warn')
    } finally {
      setGenerating(false)
    }
  }

  const tryGenerate = () => {
    if (isBusy || saving) return
    if (accepted === 0) { toast('Accept at least one screenshot before generating.', 'warn'); return }
    if (pending > 0) setConfirm(true)
    else runGenerate({ skipPending: false })
  }

  /* ---------- what is shown ---------- */
  const visible = useMemo(() => moments.filter((m) => matchesView(m, view)), [moments, view])
  const groups = useMemo(() => groupBySection(visible, plan), [visible, plan])
  const ordered = useMemo(() => groups.flatMap((g) => g.moments), [groups])
  const filtered = viewIsFiltered(view)
  const noisePending = moments.filter((m) => m.status === 'proposed' && isNoise(m))
  const focused = moments.find((m) => m.id === focusedId) || null

  const openDetail = (startId) => {
    const list = ordered.length ? ordered : moments
    if (!list.length) return
    const start = startId || list.find((m) => m.status === 'proposed')?.id || list[0].id
    setFocusedId(start)
    setDetailAt({ order: list.map((m) => m.id), startId: start })
  }

  /* ---------- keyboard: ← → move · A accept · R remove · Enter/F open ---------- */
  const keyHandler = useRef(null)
  keyHandler.current = (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return
    if (detailAt || redoFor || addAt || pickFrom || confirm || glossaryOpen) return
    if (isTypingTarget(e.target)) return
    const key = e.key.toLowerCase()
    const list = ordered
    const idx = list.findIndex((m) => m.id === focusedId)
    if (key === 'arrowright' || key === 'j' || key === 'arrowleft' || key === 'k') {
      const step = key === 'arrowright' || key === 'j' ? 1 : -1
      const next = list[idx === -1 ? 0 : Math.min(list.length - 1, Math.max(0, idx + step))]
      if (next) { e.preventDefault(); setFocusedId(next.id) }
    } else if (key === 'a' && focused?.status === 'proposed') {
      e.preventDefault(); decide(focused.id, 'accepted')
      const upcoming = nextPending(list, focused.id); if (upcoming) setFocusedId(upcoming.id)
    } else if ((key === 'r' || key === 'x' || key === 'delete') && focused && focused.status !== 'removed') {
      e.preventDefault(); decide(focused.id, 'removed')
      const upcoming = nextPending(list, focused.id); if (upcoming) setFocusedId(upcoming.id)
    } else if ((key === 'enter' || key === 'f') && (focused || list.length) && e.target === document.body) {
      e.preventDefault(); openDetail(focused?.id)
    }
  }
  useEffect(() => {
    const onKey = (e) => keyHandler.current?.(e)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  useEffect(() => {
    if (!focusedId) return
    document.querySelector(`[data-moment="${CSS.escape(focusedId)}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [focusedId])

  const cost = costOf(project)
  const hasDoc = !!project.draft
  const redoState = project.options?.resuggest || null
  const showRedoBanner = redoRunning || (redoState?.status === 'failed' && dismissedRedo !== redoState.id)
  const sessionLabel = project.session_type ? sessionTypeLabel(project.session_type, project.session_label) : null
  const meta = [sessionLabel, job.templateName, `${DETAIL_LEVELS[detail].label} detail`, cost ? `${fmtUsd(cost.total.cost_usd)} AI cost so far` : null].filter(Boolean)
  const firstTimeOf = (sectionId) => moments.filter((m) => m.sectionId === sectionId).map((m) => m.t).sort((a, b) => a - b)[0] ?? 0

  return (
    <div className="review-shell rv">
      <header className="rv-head">
        <Button variant="ghost" size="sm" icon={ArrowLeft} onClick={saveAndExit}>Jobs</Button>
        <div className="rv-title">
          <div className="rh-title">{job.name}</div>
          <div className="rv-meta">Step 2 of 3 · Choose the screenshots · {meta.join(' · ')}</div>
        </div>
        <div className="rv-progress" title={`${counts.all - pending} of ${counts.all} decided`}>
          <span>{pending ? `${pending} to review` : <><CheckCircle2 size={14} /> All reviewed</>}</span>
          <Progress value={((counts.all - pending) / Math.max(1, counts.all)) * 100} tone={pending ? '' : 'green'} style={{ width: 120 }} />
        </div>
        <Menu label="Options" icon={SlidersHorizontal} title="Screenshot and writing options">
          <div className="menu-label">Screenshots</div>
          {crop?.available ? (
            <MenuItem icon={Crop} disabled={!!toolBusy || isBusy} onClick={() => runTool('crop', () => updateProject(project.id, { crop_enabled: !crop.enabled }), crop.enabled ? 'Showing full frames.' : 'Cropped to the shared screen.')}>
              {crop.enabled ? 'Show full frames' : 'Crop to the shared screen'}
            </MenuItem>
          ) : screens == null ? (
            <MenuItem icon={ScanSearch} hint="Finds the shared screen and every screen change; no AI cost" disabled={!!toolBusy || isBusy} onClick={() => runTool('scan', () => scanScreens(project.id), 'Screen changes found.')}>
              Find screens & crop
            </MenuItem>
          ) : null}
          {canTriage && (
            <MenuItem icon={ScanEye} hint="Flags meeting video and empty screens" disabled={!!toolBusy || isBusy} onClick={() => runTool('triage', () => triageScreenshots(project.id), 'Screenshots checked. Likely noise is flagged.')}>
              {triaged ? 'Check screenshots with AI again' : 'Check screenshots with AI'}
            </MenuItem>
          )}
          <MenuItem icon={BookA} hint="Names the transcript gets wrong" onClick={() => setGlossaryOpen(true)}>
            Glossary{glossaryCount ? ` (${glossaryCount})` : ''}…
          </MenuItem>
          <div className="menu-sep" />
          <div className="menu-label">Level of detail</div>
          <div className="menu-seg">
            {Object.entries(DETAIL_LEVELS).map(([key, level]) => (
              <button key={key} className={detail === key ? 'active' : ''} title={level.summary} disabled={!!toolBusy || isBusy} onClick={() => setDetail(key)}>
                {level.label}
              </button>
            ))}
          </div>
        </Menu>
      </header>

      <div className="rv-toolbar">
        <div className="seg rv-tabs" role="tablist">
          {STATUS_FILTERS.map(([key, label]) => (
            <button key={key} role="tab" aria-selected={view.status === key} className={view.status === key ? 'active' : ''} onClick={() => setView((v) => ({ ...v, status: key }))}>
              {label} <span className="cnt">{counts[key]}</span>
            </button>
          ))}
        </div>
        <label className="rv-search">
          <Search size={14} />
          <input
            placeholder="Search"
            value={view.query}
            onChange={(e) => setView((v) => ({ ...v, query: e.target.value }))}
            onKeyDown={(e) => { if (e.key === 'Escape') setView((v) => ({ ...v, query: '' })) }}
            aria-label="Search screenshots"
          />
          {view.query && <button onClick={() => setView((v) => ({ ...v, query: '' }))} aria-label="Clear search"><X size={12} /></button>}
        </label>
        {lastBulk && (
          <span className="rv-undo">{lastBulk.label} · <a onClick={undoBulk}><Undo2 size={12} /> Undo</a></span>
        )}
        <div className="rv-actions">
          {noisePending.length > 0 && (
            <button className="chip warn" disabled={isBusy} onClick={() => runBulk('remove', noisePending)} title="The AI check thinks these are meeting video or empty screens">
              Remove {noisePending.length} likely noise
            </button>
          )}
          <Button size="sm" variant="ghost" icon={Maximize2} disabled={!visible.length} onClick={() => openDetail()} title="Go through the screenshots one at a time, large">
            Review one by one
          </Button>
          <Button size="sm" variant="secondary" icon={Check} disabled={isBusy || !bulkTargets(visible, 'accept').length} onClick={() => runBulk('accept')}>
            Accept all{filtered ? ' shown' : ''}
          </Button>
          <Button size="sm" variant="ghost" icon={X} disabled={isBusy || !bulkTargets(visible, 'remove').length} onClick={() => runBulk('remove')}>
            Remove all{filtered ? ' shown' : ''}
          </Button>
          <Button size="sm" variant="ghost" icon={Wand2} disabled={isBusy} onClick={() => setRedoFor({ sectionId: null })} title="Replace the suggestions with a new set that follows your instructions">
            Remove all & redo…
          </Button>
        </div>
      </div>

      <div className="rv-board">
        {showRedoBanner && (
          <RedoBanner state={redoState} plan={plan} running={redoRunning} onDismiss={() => setDismissedRedo(redoState?.id)} />
        )}
        {groups.length === 0 && (
          <div className="rv-empty">
            {counts.all
              ? <>No screenshots match. <a onClick={() => setView(EMPTY_VIEW)}>Show all</a></>
              : <>No screenshots were suggested. Use “Remove all & redo…” to ask for some, or add your own from a section’s menu.</>}
          </div>
        )}
        {groups.map((group) => (
          <section key={group.id || 'loose'} className="sg">
            <SectionHeader
              group={group}
              busy={isBusy}
              onBulk={(action) => runBulk(action, group.moments)}
              onRedo={() => setRedoFor({ sectionId: group.id })}
              onAddFrame={() => setPickFrom({ t: firstTimeOf(group.id), sectionId: group.id })}
            />
            <div className="sg-grid">
              {group.moments.map((m) => (
                <MomentCard
                  key={m.id}
                  m={m}
                  focused={focusedId === m.id}
                  busy={isBusy}
                  onOpen={(id) => openDetail(id)}
                  onDecide={(id, status) => { setFocusedId(id); decide(id, status) }}
                />
              ))}
            </div>
          </section>
        ))}
      </div>

      <footer className="review-foot rv-foot">
        <span className="rf-note">
          {redoRunning
            ? <><Spinner size={14} /> Redoing the suggestions…</>
            : pending > 0
              ? <><AlertTriangle size={14} style={{ color: 'var(--amber)' }} /> {plural(pending, 'screenshot')} still to review. Click one to see it large; <kbd>A</kbd> accepts, <kbd>R</kbd> removes.</>
              : <><CheckCircle2 size={14} style={{ color: 'var(--green)' }} /> All reviewed. {plural(accepted, 'screenshot')} will be in the document.</>}
          {saving && <span className="rv-saving">Saving…</span>}
        </span>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 10 }}>
          <Button variant="secondary" onClick={saveAndExit}>Save & exit</Button>
          <Button variant="ai" size="lg" icon={generating ? undefined : Sparkles} disabled={isBusy || saving} onClick={tryGenerate}>
            {generating ? <Spinner size={15} /> : null}
            {hasDoc ? 'Update the draft' : 'Generate documentation'}
            {estimate?.steps?.authoring?.cost_usd != null && <span className="btn-est">≈ {fmtUsd(estimate.steps.authoring.cost_usd)}</span>}
            <ArrowRight size={15} />
          </Button>
        </div>
      </footer>

      {detailAt && (
        <ShotDetail
          order={detailAt.order}
          startId={detailAt.startId}
          moments={moments}
          merged={merged}
          screens={screens}
          video={video}
          busy={isBusy}
          savedFlash={savedFlash}
          onDecide={decide}
          onRetime={retime}
          onFeedback={onFeedback}
          onAddFrame={(t, sectionId) => { setDetailAt(null); setAddAt({ t, sectionId }) }}
          onClose={() => setDetailAt(null)}
        />
      )}

      {pickFrom && (
        <FramePicker
          video={video}
          moments={moments}
          startAt={pickFrom.t}
          onPick={(t) => { setAddAt({ t, sectionId: pickFrom.sectionId }); setPickFrom(null) }}
          onClose={() => setPickFrom(null)}
        />
      )}

      {redoFor && (
        <RedoModal
          plan={plan}
          moments={moments}
          initialSectionId={redoFor.sectionId}
          estimateUsd={estimate?.resuggest_usd ?? estimate?.steps?.resuggest?.cost_usd ?? null}
          history={project.options?.resuggest_history || []}
          onSubmit={submitRedo}
          onClose={() => setRedoFor(null)}
        />
      )}

      {glossaryOpen && (
        <GlossaryModal project={project} onClose={() => setGlossaryOpen(false)} onSaved={onAccept} />
      )}

      {addAt && (
        <AddMomentModal
          time={addAt.t}
          videoSrc={job.source.videoUrl}
          plan={plan}
          defaultSectionId={addAt.sectionId}
          busy={isBusy}
          onAdd={addMoment}
          onClose={() => setAddAt(null)}
        />
      )}

      {confirm && (
        <Modal
          title={`${plural(pending, 'screenshot')} still to review`}
          sub="Accept them all, or skip them: skipped screenshots are left out and those parts are written as text. You can come back and change this later."
          onClose={() => setConfirm(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setConfirm(false)}>Keep reviewing</Button>
              <Button variant="secondary" icon={Check} onClick={() => { setConfirm(false); runBulk('accept', moments) }}>Accept them all</Button>
              <Button variant="ai" icon={Sparkles} onClick={() => runGenerate({ skipPending: true })}>Skip them & generate</Button>
            </>
          }
        >
          <div className="confirm-thumbs">
            {moments.filter((m) => m.status === 'proposed').slice(0, 12).map((m) => (
              <button key={m.id} className="confirm-thumb" onClick={() => { setConfirm(false); openDetail(m.id) }} title={m.caption}>
                {m.thumb ? <img src={m.thumb} alt="" /> : null}
                <span>{fmtTime(m.t)}</span>
              </button>
            ))}
            {pending > 12 && <span className="confirm-more">+{pending - 12} more</span>}
          </div>
        </Modal>
      )}
    </div>
  )
}
