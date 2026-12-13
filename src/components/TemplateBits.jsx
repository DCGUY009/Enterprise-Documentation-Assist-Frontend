import React, { useState } from 'react'
import {
  MonitorPlay, Wrench, Handshake, GraduationCap, PenSquare, ShieldAlert,
  Plus, Trash2, ArrowUp, ArrowDown, Camera, Sparkles, LibraryBig,
} from 'lucide-react'
import { Button, Badge, Modal, Field } from './ui.jsx'
import { TONE_OPTIONS, DETAIL_OPTIONS, FIGURE_OPTIONS, blankTemplate } from '../data/templates.js'
import { uid, relTime } from '../lib/utils.js'
import { getSettings } from '../lib/settings.js'

export const TEMPLATE_KINDS = {
  demo: { icon: MonitorPlay, color: '#4f46e5', bg: '#eef0fe' },
  install: { icon: Wrench, color: '#0d9488', bg: '#e6f7f5' },
  engagement: { icon: Handshake, color: '#b45309', bg: '#fdf1e2' },
  training: { icon: GraduationCap, color: '#be185d', bg: '#fdeef4' },
  custom: { icon: PenSquare, color: '#7c3aed', bg: '#f4effe' },
  rca: { icon: ShieldAlert, color: '#b42318', bg: '#fdecec' },
}

export function TemplateIcon({ tpl, size = 36, iconSize = 17 }) {
  const k = tpl.id === 'tpl_rca' ? TEMPLATE_KINDS.rca : (TEMPLATE_KINDS[tpl.kind] || TEMPLATE_KINDS.custom)
  const Icon = k.icon
  return (
    <span className="tpl-ic" style={{ width: size, height: size, color: k.color, background: k.bg }}>
      <Icon size={iconSize} strokeWidth={2} />
    </span>
  )
}

/* ============================================================
   Preview modal — the document skeleton this template produces
   ============================================================ */
export function TemplatePreviewModal({ tpl, onClose, onUse, onEdit }) {
  return (
    <Modal
      title={tpl.name}
      sub={tpl.builtIn ? 'Built-in template' : `Custom template · by ${tpl.author || 'you'}`}
      icon={<TemplateIcon tpl={tpl} size={40} iconSize={19} />}
      onClose={onClose}
      width={720}
      footer={
        <>
          {onEdit && !tpl.builtIn && <Button variant="secondary" icon={PenSquare} onClick={onEdit}>Edit template</Button>}
          <div style={{ flex: 1 }} />
          <Button variant="ghost" onClick={onClose}>Close</Button>
          {onUse && <Button variant="primary" icon={Sparkles} onClick={onUse}>Use in a new job</Button>}
        </>
      }
    >
      <div className="tpl-preview">
        <div className="tpl-skeleton">
          <div className="tsk-page">
            <div className="tsk-title" />
            <div className="tsk-meta" />
            {(tpl.sections.length ? tpl.sections : ['Planned from your intent', 'Planned from your intent', 'Planned from your intent']).map((s, i) => (
              <div key={i} className="tsk-sec">
                <div className="tsk-h"><span>{i + 1}</span> {tpl.sections.length ? s : <em style={{ color: 'var(--text-3)', fontWeight: 500 }}>{s}…</em>}</div>
                <div className="tsk-line" style={{ width: '96%' }} />
                <div className="tsk-line" style={{ width: '88%' }} />
                {tpl.figures !== 'Minimal' && i % 2 === 1 && (
                  <div className="tsk-fig"><Camera size={12} /> screenshot from the session</div>
                )}
              </div>
            ))}
          </div>
        </div>
        <div className="tpl-preview-side">
          <p className="tpl-desc">{tpl.description}</p>
          <div className="tpl-opts">
            <div><span className="k">Tone</span><span className="v">{tpl.tone}</span></div>
            <div><span className="k">Detail level</span><span className="v">{tpl.detail}</span></div>
            <div><span className="k">Screenshots</span><span className="v">{tpl.figures}</span></div>
            <div><span className="k">Sections</span><span className="v">{tpl.sections.length || 'AI-planned'}</span></div>
            <div><span className="k">Used by</span><span className="v">{tpl.usedCount} job{tpl.usedCount === 1 ? '' : 's'}</span></div>
          </div>
          <div className="tpl-note">
            {tpl.sections.length
              ? 'The agent writes into this skeleton — sections with nothing said about them in the session are dropped, and reviewed screenshots land in the sections they illustrate.'
              : 'This built-in document type has no fixed skeleton: the agent proposes a section plan from your stated intent, and you review it (with every screenshot) before anything is written.'}
          </div>
        </div>
      </div>
    </Modal>
  )
}

/* ============================================================
   Editor modal — create or edit a template
   ============================================================ */
export function TemplateEditorModal({ initial, onSave, onClose }) {
  const [tpl, setTpl] = useState(() => initial ? { ...initial, sections: [...initial.sections] } : blankTemplate())
  const set = (patch) => setTpl((t) => ({ ...t, ...patch }))

  const setSection = (i, v) => set({ sections: tpl.sections.map((s, j) => (j === i ? v : s)) })
  const move = (i, dir) => {
    const s = [...tpl.sections]
    const j = i + dir
    if (j < 0 || j >= s.length) return
    ;[s[i], s[j]] = [s[j], s[i]]
    set({ sections: s })
  }
  const remove = (i) => set({ sections: tpl.sections.filter((_, j) => j !== i) })
  const add = () => set({ sections: [...tpl.sections, ''] })

  const valid = tpl.name.trim().length > 1 && tpl.sections.filter((s) => s.trim()).length >= 3

  const save = () => {
    onSave({
      ...tpl,
      id: tpl.id || uid('tpl'),
      name: tpl.name.trim(),
      sections: tpl.sections.map((s) => s.trim()).filter(Boolean),
      kind: initial?.builtIn ? tpl.kind : 'custom',
      builtIn: false,
      author: tpl.author || getSettings().profile.name,
      updatedAt: Date.now(),
    })
  }

  return (
    <Modal
      title={initial && !initial.builtIn ? 'Edit template' : 'New template'}
      sub="Define the skeleton the agent writes into — you can reuse it on any future job."
      icon={<span className="tpl-ic" style={{ width: 40, height: 40, color: 'var(--violet)', background: 'var(--violet-tint)' }}><LibraryBig size={19} strokeWidth={2} /></span>}
      onClose={onClose}
      width={640}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!valid} onClick={save}>Save template</Button>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <Field label="Template name">
          <input className="input" autoFocus placeholder="e.g. POC Evaluation Report" value={tpl.name} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field label="Description" hint="when should someone pick this template?">
          <textarea className="textarea" style={{ minHeight: 56 }} placeholder="What kind of session is this for, and what should the document achieve?" value={tpl.description} onChange={(e) => set({ description: e.target.value })} />
        </Field>

        <Field label="Document sections" hint="in order — at least 3">
          <div className="tpl-sections-edit">
            {tpl.sections.map((s, i) => (
              <div key={i} className="tse-row">
                <span className="tse-num">{i + 1}</span>
                <input className="input" placeholder="Section title" value={s} onChange={(e) => setSection(i, e.target.value)} />
                <button className="icon-btn" data-tip="Move up" onClick={() => move(i, -1)} disabled={i === 0}><ArrowUp size={14} /></button>
                <button className="icon-btn" data-tip="Move down" onClick={() => move(i, 1)} disabled={i === tpl.sections.length - 1}><ArrowDown size={14} /></button>
                <button className="icon-btn" data-tip="Remove" onClick={() => remove(i)}><Trash2 size={14} /></button>
              </div>
            ))}
            <button className="tse-add" onClick={add}><Plus size={14} /> Add section</button>
          </div>
        </Field>

        <div className="tpl-opt-row">
          <Field label="Tone">
            <select className="select" value={tpl.tone} onChange={(e) => set({ tone: e.target.value })}>
              {TONE_OPTIONS.map((o) => <option key={o}>{o}</option>)}
            </select>
          </Field>
          <Field label="Detail level">
            <select className="select" value={tpl.detail} onChange={(e) => set({ detail: e.target.value })}>
              {DETAIL_OPTIONS.map((o) => <option key={o}>{o}</option>)}
            </select>
          </Field>
          <Field label="Screenshot density">
            <select className="select" value={tpl.figures} onChange={(e) => set({ figures: e.target.value })}>
              {FIGURE_OPTIONS.map((o) => <option key={o}>{o}</option>)}
            </select>
          </Field>
        </div>
      </div>
    </Modal>
  )
}

/* ============================================================
   Full card (Templates page)
   ============================================================ */
export function TemplateCard({ tpl, onPreview, onEdit, onDuplicate }) {
  return (
    <div className="tpl-card card" onClick={onPreview}>
      <div className="tpl-card-head">
        <TemplateIcon tpl={tpl} />
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
          {tpl.builtIn
            ? <Badge tone="gray">Built-in</Badge>
            : <Badge tone="violet">Custom</Badge>}
        </div>
      </div>
      <div className="tpl-card-name">{tpl.name}</div>
      <div className="tpl-card-desc">{tpl.description}</div>
      <div className="tpl-card-secs">
        {tpl.sections.length === 0 && <span className="tpl-sec-chip more">Sections planned by the AI from your intent</span>}
        {tpl.sections.slice(0, 3).map((s) => <span key={s} className="tpl-sec-chip">{s}</span>)}
        {tpl.sections.length > 3 && <span className="tpl-sec-chip more">+{tpl.sections.length - 3} more</span>}
      </div>
      <div className="tpl-card-foot">
        <span>{tpl.usedCount} job{tpl.usedCount === 1 ? '' : 's'}{tpl.updatedAt ? ` · updated ${relTime(tpl.updatedAt)}` : ' · built-in'}</span>
        <span className="tpl-card-actions" onClick={(e) => e.stopPropagation()}>
          {!tpl.builtIn && <Button size="xs" variant="ghost" onClick={onEdit}>Edit</Button>}
          <Button size="xs" variant="ghost" onClick={onDuplicate}>Duplicate</Button>
        </span>
      </div>
    </div>
  )
}
