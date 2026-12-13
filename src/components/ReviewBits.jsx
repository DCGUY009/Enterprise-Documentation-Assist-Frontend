import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  Check, X, Undo2, ChevronLeft, ChevronRight, RefreshCw, Play, Quote, Sparkles,
  AlertTriangle, MoreHorizontal, Camera, Crosshair, ImagePlus, CheckCircle2,
} from 'lucide-react'
import { Button, Modal, Spinner } from './ui.jsx'
import { VideoPlayer } from './VideoPlayer.jsx'
import { SUGGESTION_SOURCES } from '../lib/api.js'
import { REDO_PRESETS, appendPreset, isNoise, plural } from '../lib/review.js'
import { excerptAround } from '../lib/vtt.js'
import { fmtTime, relTime } from '../lib/utils.js'
import { fmtUsd } from '../lib/cost.js'

/* ============================================================
   Menu — a small popover for secondary actions
   ============================================================ */
export function Menu({ label, icon: Icon = MoreHorizontal, title, align = 'right', children, className = '' }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return undefined
    const onDown = (e) => { if (!ref.current?.contains(e.target)) setOpen(false) }
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  return (
    <div className={`menu ${className}`} ref={ref}>
      <button
        className={`menu-trigger ${label ? 'with-label' : ''} ${open ? 'open' : ''}`}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={title}
      >
        <Icon size={15} />{label && <span>{label}</span>}
      </button>
      {open && (
        <div className={`menu-panel ${align}`} role="menu" onClick={(e) => { if (e.target.closest('[data-close]')) setOpen(false) }}>
          {children}
        </div>
      )}
    </div>
  )
}

export function MenuItem({ icon: Icon, children, hint, disabled, onClick, danger }) {
  return (
    <button className={`menu-item ${danger ? 'danger' : ''}`} role="menuitem" disabled={disabled} onClick={onClick} data-close>
      {Icon ? <Icon size={14} /> : <span style={{ width: 14 }} />}
      <span className="mi-text">{children}{hint && <em>{hint}</em>}</span>
    </button>
  )
}

/* ============================================================
   Screenshot card: the picture, what it is for, one decision
   ============================================================ */
export function MomentCard({ m, focused, busy, onOpen, onDecide }) {
  const stop = (fn) => (e) => { e.stopPropagation(); fn() }
  // Your own screenshots toggle between kept and removed; suggestions go back to review.
  const undoTo = m.origin === 'user' ? (m.status === 'removed' ? 'accepted' : 'removed') : 'proposed'
  return (
    <div className={`shot ${m.status} ${focused ? 'focused' : ''}`} data-moment={m.id}>
      <button className="shot-img" onClick={() => onOpen(m.id)} title="Open large">
        {m.thumb ? <img src={m.thumb} alt={m.caption} loading="lazy" /> : <span className="shot-loading"><Spinner size={16} /></span>}
        {m.status === 'accepted' && <span className="shot-badge ok" title="Accepted"><Check size={13} strokeWidth={3} /></span>}
        {m.status === 'removed' && <span className="shot-badge rm">Removed</span>}
        {isNoise(m) && m.status !== 'removed' && <span className="shot-noise" title={m.triage.shows}>Likely noise</span>}
        <span className="shot-time">{fmtTime(m.t)}</span>
      </button>
      <div className="shot-body">
        <div className="shot-caption" title={m.caption}>{m.caption}</div>
        <div className="shot-actions">
          {m.status === 'proposed' ? (
            <>
              <button className="sa rm" disabled={busy} onClick={stop(() => onDecide(m.id, 'removed'))} title="Remove (R)">
                <X size={13} strokeWidth={2.6} /> Remove
              </button>
              <button className="sa ok" disabled={busy} onClick={stop(() => onDecide(m.id, 'accepted'))} title="Accept (A)">
                <Check size={13} strokeWidth={2.8} /> Accept
              </button>
            </>
          ) : (
            <>
              <span className={`sa-state ${m.status}`}>{m.status === 'accepted' ? (m.origin === 'user' ? 'Added by you' : 'Accepted') : 'Removed'}</span>
              <button
                className="sa link" disabled={busy}
                onClick={stop(() => onDecide(m.id, undoTo))}
              >
                {m.origin === 'user' ? (m.status === 'removed' ? 'Restore' : 'Remove') : 'Undo'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

/* ============================================================
   Section group header: what the section covers + section actions
   ============================================================ */
export function SectionHeader({ group, busy, onBulk, onRedo, onAddFrame }) {
  const [open, setOpen] = useState(false)
  const pending = group.moments.filter((m) => m.status === 'proposed').length
  const accepted = group.moments.filter((m) => m.status === 'accepted').length
  const removable = group.moments.filter((m) => m.origin !== 'user' && m.status !== 'removed').length
  return (
    <>
      <div className="sg-head">
        <span className="sg-num">{group.number ?? '+'}</span>
        <div className="sg-text">
          <div className="sg-title">{group.title}</div>
          {group.summary && (
            <button className="sg-summary" onClick={() => setOpen((v) => !v)} title={open ? 'Hide what this section covers' : 'What this section will cover'}>
              {group.summary}
            </button>
          )}
        </div>
        <span className="sg-count">{pending ? `${pending} to review` : `${accepted} of ${group.moments.length} accepted`}</span>
        {pending > 0 && (
          <button className="link-btn ok" disabled={busy} onClick={() => onBulk('accept')} title="Accept this section's pending screenshots">
            <Check size={13} /> Accept {pending}
          </button>
        )}
        {group.id && (
          <Menu title="More for this section">
            <MenuItem icon={X} disabled={busy || !removable} onClick={() => onBulk('remove')}>Remove this section's suggestions</MenuItem>
            <MenuItem icon={RefreshCw} disabled={busy} onClick={onRedo}>Redo this section with a prompt…</MenuItem>
            <MenuItem icon={ImagePlus} disabled={busy} onClick={onAddFrame}>Add a screenshot from the video…</MenuItem>
          </Menu>
        )}
      </div>
      {open && group.keyPoints?.length > 0 && (
        <ul className="sg-points">{group.keyPoints.map((point, i) => <li key={i}>{point}</li>)}</ul>
      )}
    </>
  )
}

/* ============================================================
   Detail view: one screenshot large, with everything about it
   ============================================================ */
export function ShotDetail({
  order, moments, startId, merged, screens, video, busy, savedFlash,
  onDecide, onRetime, onFeedback, onAddFrame, onClose,
}) {
  const byId = useMemo(() => Object.fromEntries(moments.map((m) => [m.id, m])), [moments])
  const ids = useMemo(() => order.filter((id) => byId[id]), [order, byId])
  const [id, setId] = useState(startId && byId[startId] ? startId : ids[0])
  const [picking, setPicking] = useState(false)
  const playerRef = useRef(null)
  const index = Math.max(0, ids.indexOf(id))
  const m = byId[ids[index]]
  const go = (delta) => { const next = ids[index + delta]; if (next) { setId(next); setPicking(false) } }

  const decideAndAdvance = (status) => {
    if (!m || busy) return
    onDecide(m.id, status)
    const after = [...ids.slice(index + 1), ...ids.slice(0, index)]
    const next = after.find((other) => byId[other]?.status === 'proposed') || ids[index + 1]
    if (next) { setId(next); setPicking(false) }
  }

  const screenIndex = useMemo(() => {
    if (!screens || !m) return -1
    let found = -1
    screens.forEach((s, i) => { if (s.at <= m.t + 0.05) found = i })
    return found
  }, [screens, m])
  const prevScreen = screens && screenIndex > 0 ? screens[screenIndex - 1] : null
  const nextScreen = screens ? screens[screenIndex + 1] || null : null

  const keys = useRef(null)
  keys.current = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const tag = e.target?.tagName
    if (tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT' || e.target?.closest?.('.vp')) {
      if (e.key === 'Escape') e.target.blur?.()
      return
    }
    const key = e.key.toLowerCase()
    if (key === 'escape') { e.preventDefault(); picking ? setPicking(false) : onClose() }
    else if (key === 'arrowright' || key === 'j') { e.preventDefault(); go(1) }
    else if (key === 'arrowleft' || key === 'k') { e.preventDefault(); go(-1) }
    else if (key === 'a' && m?.status === 'proposed') { e.preventDefault(); decideAndAdvance('accepted') }
    else if ((key === 'r' || key === 'x' || key === 'delete') && m && m.status !== 'removed') { e.preventDefault(); decideAndAdvance('removed') }
    else if (key === 'u' && m && m.status !== 'proposed' && m.origin !== 'user') { e.preventDefault(); onDecide(m.id, 'proposed') }
  }
  useEffect(() => {
    const onKey = (e) => keys.current?.(e)
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
  useEffect(() => {
    if (picking && m) setTimeout(() => playerRef.current?.seek(m.t), 80)
  }, [picking]) // eslint-disable-line react-hooks/exhaustive-deps

  const excerpt = useMemo(() => (m && merged.length ? excerptAround(merged, m.t) : []), [m, merged])
  if (!m) return null
  const source = m.suggestedBy && SUGGESTION_SOURCES[m.suggestedBy]
  const pendingLeft = ids.filter((other) => byId[other]?.status === 'proposed').length

  return (
    <div className="sd-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sd-box" role="dialog" aria-label="Screenshot detail">
        <div className="sd-head">
          <span className="sd-pos">{index + 1} of {ids.length}</span>
          <span className="sd-sec">{m.sectionNumber ? `${m.sectionNumber}. ` : ''}{m.sectionTitle || 'Not linked to a section'}</span>
          <span className="sd-left">{pendingLeft ? `${pendingLeft} to review` : <><CheckCircle2 size={13} /> All reviewed</>}</span>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>

        <div className="sd-body">
          <div className="sd-main">
            <div className="sd-stage">
              {picking ? (
                <VideoPlayer
                  ref={playerRef}
                  src={video.src}
                  vttUrl={video.vttUrl}
                  duration={video.duration}
                  markers={moments}
                  selectedId={m.id}
                  onSelectMarker={(other) => { setId(other); setPicking(false) }}
                  onMarkFrame={(t) => onAddFrame(t, m.sectionId)}
                />
              ) : (
                <>
                  <button className="sd-nav prev" disabled={index === 0} onClick={() => go(-1)} aria-label="Previous screenshot"><ChevronLeft size={26} /></button>
                  {m.thumb ? <img src={m.thumb} alt={m.caption} /> : <div className="sd-loading"><Spinner size={22} /></div>}
                  <button className="sd-nav next" disabled={index >= ids.length - 1} onClick={() => go(1)} aria-label="Next screenshot"><ChevronRight size={26} /></button>
                  <span className="sd-time"><Camera size={11} /> {fmtTime(m.t)}</span>
                </>
              )}
            </div>
            <div className="sd-frame-row">
              {picking ? (
                <>
                  <span className="sd-hint">Play or scrub to the right moment, then:</span>
                  <Button size="sm" variant="secondary" icon={Crosshair} disabled={busy} onClick={() => { onRetime(m.id, playerRef.current?.getTime() ?? m.t); setPicking(false) }}>
                    Use this frame instead
                  </Button>
                  <Button size="sm" variant="ghost" icon={ImagePlus} disabled={busy} onClick={() => onAddFrame(playerRef.current?.getTime() ?? m.t, m.sectionId)}>
                    Add as a new screenshot
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setPicking(false)}>Back</Button>
                </>
              ) : (
                <>
                  {screens && (
                    <>
                      <Button size="sm" variant="ghost" icon={ChevronLeft} disabled={!prevScreen || busy} onClick={() => onRetime(m.id, prevScreen.t)} title={prevScreen ? `Use the screen at ${fmtTime(prevScreen.t)}` : 'No earlier screen'}>
                        Earlier screen
                      </Button>
                      <Button size="sm" variant="ghost" disabled={!nextScreen || busy} onClick={() => onRetime(m.id, nextScreen.t)} title={nextScreen ? `Use the screen at ${fmtTime(nextScreen.t)}` : 'No later screen'}>
                        Later screen <ChevronRight size={14} />
                      </Button>
                    </>
                  )}
                  <Button size="sm" variant="ghost" icon={Play} onClick={() => setPicking(true)} style={{ marginLeft: 'auto' }}>
                    Pick a frame from the video
                  </Button>
                </>
              )}
            </div>
          </div>

          <aside className="sd-aside">
            <div className="sd-scroll">
              <div className="sd-caption">{m.caption}</div>
              {isNoise(m) && <div className="sd-noise"><AlertTriangle size={13} /> The AI check thinks this is not documentation content: {m.triage.shows}</div>}
              <div className="sd-block">
                <div className="sd-label"><Sparkles size={12} /> Why it was suggested</div>
                <div className="sd-text">{m.reason || 'You added this screenshot.'}</div>
              </div>
              {(excerpt.length > 0 || m.excerpt) && (
                <div className="sd-block">
                  <div className="sd-label"><Quote size={12} /> What was being said</div>
                  <div className="sd-text quote">{excerpt.length ? excerpt.slice(0, 4).map((c) => c.text).join(' ') : m.excerpt}</div>
                </div>
              )}
              <div className="sd-block">
                <label className="sd-label" htmlFor="sd-note">
                  Note for the writer <span className="sd-optional">optional</span>
                  {savedFlash && <span className="sd-saved"><CheckCircle2 size={11} /> saved</span>}
                </label>
                <textarea
                  id="sd-note"
                  className="textarea"
                  placeholder="What should the document say about this screen?"
                  value={m.feedback || ''}
                  disabled={busy}
                  onChange={(e) => onFeedback(m.id, e.target.value)}
                />
              </div>
              <details className="sd-more">
                <summary>More details</summary>
                <dl>
                  {source && <><dt>Suggested by</dt><dd>{source.label}</dd></>}
                  {m.confidence != null && <><dt>Confidence</dt><dd>{(m.confidence * 100).toFixed(0)}%</dd></>}
                  {m.contentBrief && <><dt>Planned use</dt><dd>{m.contentBrief}</dd></>}
                  {m.signals?.length > 0 && <><dt>Signals</dt><dd>{m.signals.join(' · ')}</dd></>}
                  {m.timingNote && <><dt>Timing</dt><dd>{m.timingNote}</dd></>}
                </dl>
              </details>
            </div>
            <div className="sd-decide">
              {m.status === 'proposed' ? (
                <>
                  <Button variant="danger" icon={X} disabled={busy} onClick={() => decideAndAdvance('removed')}>Remove <kbd>R</kbd></Button>
                  <Button variant="success" icon={Check} disabled={busy} onClick={() => decideAndAdvance('accepted')}>Accept <kbd>A</kbd></Button>
                </>
              ) : (
                <>
                  <span className={`sd-state ${m.status}`}>
                    {m.status === 'accepted' ? <><Check size={14} /> {m.origin === 'user' ? 'Added by you' : 'Accepted'}</> : <><X size={14} /> Removed</>}
                  </span>
                  <Button
                    variant="ghost" icon={Undo2} disabled={busy}
                    onClick={() => onDecide(m.id, m.origin === 'user' ? (m.status === 'removed' ? 'accepted' : 'removed') : 'proposed')}
                  >
                    {m.origin === 'user' ? (m.status === 'removed' ? 'Restore' : 'Remove') : <>Undo <kbd>U</kbd></>}
                  </Button>
                </>
              )}
            </div>
          </aside>
        </div>
        <div className="sd-keys">← → move · A accept · R remove · U undo · Esc close</div>
      </div>
    </div>
  )
}

/* ============================================================
   Pick a frame from the video (to add your own screenshot)
   ============================================================ */
export function FramePicker({ video, moments, startAt, onPick, onClose }) {
  const playerRef = useRef(null)
  useEffect(() => { const t = setTimeout(() => playerRef.current?.seek(startAt || 0), 120); return () => clearTimeout(t) }, [startAt])
  return (
    <Modal
      title="Add a screenshot from the video"
      sub="Play or scrub to the moment you want, then add it. The server captures that exact frame."
      width={860}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon={ImagePlus} onClick={() => onPick(playerRef.current?.getTime() ?? 0)}>Add this frame</Button>
        </>
      }
    >
      <VideoPlayer
        ref={playerRef}
        src={video.src}
        vttUrl={video.vttUrl}
        duration={video.duration}
        markers={moments}
        onSelectMarker={() => {}}
        onMarkFrame={(t) => onPick(t)}
      />
    </Modal>
  )
}

/* ============================================================
   Redo the suggestions with a prompt
   ============================================================ */
export function RedoModal({ plan, moments, initialSectionId, estimateUsd, history, onSubmit, onClose }) {
  const [sectionId, setSectionId] = useState(initialSectionId || 'all')
  const [instruction, setInstruction] = useState('')
  const [keepAccepted, setKeepAccepted] = useState(true)
  const inScope = moments.filter((m) => sectionId === 'all' || m.sectionId === sectionId)
  const ai = inScope.filter((m) => m.origin !== 'user')
  const accepted = ai.filter((m) => m.status === 'accepted').length
  const replacing = keepAccepted ? ai.length - accepted : ai.length
  const yours = inScope.length - ai.length
  const last = history?.length ? history[history.length - 1] : null
  const valid = instruction.trim().length >= 3
  const submit = () => valid && onSubmit({
    instruction: instruction.trim(),
    keepAccepted,
    sectionIds: sectionId === 'all' ? [] : [sectionId],
  })
  return (
    <Modal
      title="Remove all & redo the screenshots"
      sub="Say what the screenshots should focus on. The agent re-reads the session and proposes a new set; the outline stays the same."
      width={600}
      onClose={onClose}
      footer={
        <>
          <span className="redo-cost">{estimateUsd != null ? `≈ ${fmtUsd(estimateUsd)} AI cost` : ''}</span>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="ai" icon={RefreshCw} disabled={!valid} onClick={submit}>Replace {replacing} and redo</Button>
        </>
      }
    >
      <div className="redo-form">
        <textarea
          id="redo-instruction"
          className="textarea"
          autoFocus
          maxLength={2000}
          aria-label="What should the screenshots focus on?"
          placeholder="e.g. Only the architecture diagrams and the final configuration screens. Skip the meeting intro and the Q&A."
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit() }}
        />
        <div className="redo-presets">
          {REDO_PRESETS.map((preset) => (
            <button key={preset} className="chip" onClick={() => setInstruction((t) => appendPreset(t, preset))}>+ {preset}</button>
          ))}
        </div>
        {last && (
          <div className="redo-last">
            Last time{last.finished_at ? ` (${relTime(Date.parse(last.finished_at))})` : ''}: “{last.instruction}” <a onClick={() => setInstruction(last.instruction)}>use again</a>
          </div>
        )}
        <div className="redo-row">
          <select className="select" value={sectionId} onChange={(e) => setSectionId(e.target.value)} aria-label="Which sections">
            <option value="all">Every section</option>
            {plan.map((s, i) => <option key={s.id} value={s.id}>{i + 1}. {s.title}</option>)}
          </select>
          <label className="redo-check">
            <input type="checkbox" checked={keepAccepted} onChange={(e) => setKeepAccepted(e.target.checked)} />
            Keep the {plural(accepted, 'screenshot')} I accepted
          </label>
        </div>
        <div className="redo-summary">
          Replaces <b>{plural(replacing, 'suggestion')}</b>{yours ? `; the ${plural(yours, 'screenshot')} you added ${yours === 1 ? 'stays' : 'stay'}` : ''}. Takes about a minute.
        </div>
      </div>
    </Modal>
  )
}

/** Shown while a redo runs, and after one fails. */
export function RedoBanner({ state, plan, running, onDismiss }) {
  if (!state) return null
  const scope = state.section_ids?.length
    ? state.section_ids.map((id) => plan.find((s) => s.id === id)?.title || id).join(', ')
    : 'every section'
  if (running) {
    return (
      <div className="redo-banner running">
        <Spinner size={15} />
        <span><b>Redoing the screenshots for {scope}:</b> “{state.instruction}”</span>
      </div>
    )
  }
  if (state.status === 'failed') {
    return (
      <div className="redo-banner failed">
        <AlertTriangle size={15} />
        <span><b>The redo failed:</b> {state.error}. Your previous suggestions are unchanged.</span>
        <button className="icon-btn" onClick={onDismiss} aria-label="Dismiss"><X size={14} /></button>
      </div>
    )
  }
  return null
}

