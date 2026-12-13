import React, { useEffect, useRef, useState } from 'react'
import {
  UploadCloud, Video, FileText, X,
  Sparkles, ArrowLeft, ArrowRight, Check, CheckCircle2, Wand2, Plus,
  AlertTriangle, RefreshCw, Coins, ScanEye, Mic, Target,
} from 'lucide-react'
import { Topbar } from '../components/shell.jsx'
import { Button, Field, Progress, Spinner, useToast } from '../components/ui.jsx'
import { JOB_TYPES, SESSION_TYPE_ORDER, sessionTypeLabel } from '../data/mock.js'
import { DETAIL_LEVELS, TYPE_TO_TEMPLATE, templateDetailLevel, templateJobFields } from '../data/templates.js'
import { SessionTypeIcon } from '../components/SessionType.jsx'
import { TemplateIcon, TemplateEditorModal, TemplatePreviewModal } from '../components/TemplateBits.jsx'
import { estimateNewJob, fetchSessionTypes, fetchSystem, uploadProject } from '../lib/api.js'
import { fmtUsd } from '../lib/cost.js'
import { GLOSSARY_PLACEHOLDER, GlossaryHelp, glossaryTermCount } from '../components/JobAids.jsx'
import { getSettings } from '../lib/settings.js'
import { fmtBytes, fmtDuration } from '../lib/utils.js'
import { getVideoDuration } from '../lib/frames.js'

function FileSlot({ kind, file, onPick, onClear, optionalHint }) {
  const inputRef = useRef(null)
  const [drag, setDrag] = useState(false)
  const isVideo = kind === 'video'
  const Icon = isVideo ? Video : FileText

  if (file) {
    return (
      <div className="file-card">
        <span className="fc-ic" style={{ background: isVideo ? 'var(--primary-tint)' : 'var(--blue-tint)', color: isVideo ? 'var(--primary)' : 'var(--blue)' }}>
          <Icon size={17} strokeWidth={2} />
        </span>
        <div style={{ minWidth: 0 }}>
          <div className="fc-name">{file.name}</div>
          <div className="fc-meta">
            {fmtBytes(file.size)}{file.duration ? ` · ${fmtDuration(file.duration)}` : ''}
          </div>
        </div>
        <div className="fc-right">
          <CheckCircle2 size={16} style={{ color: 'var(--green)' }} />
          <button className="icon-btn" onClick={onClear} aria-label="Remove file"><X size={15} /></button>
        </div>
      </div>
    )
  }

  return (
    <>
      <div
        className={`dropzone ${drag ? 'drag' : ''}`}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files?.[0]; if (f) onPick(f) }}
      >
        <span className="dz-ic"><UploadCloud size={19} strokeWidth={2} /></span>
        <span className="dz-title">{isVideo ? 'Drop the session recording' : 'Drop the transcript'} or <span>browse</span></span>
        <span className="dz-hint">{isVideo ? 'MP4, WebM, MOV or MKV · up to 2 GB' : 'VTT, SRT, timestamped TXT or JSON — as exported by Teams / Zoom'}</span>
        {optionalHint && <span className="dz-hint dz-optional"><Mic size={12} /> {optionalHint}</span>}
      </div>
      <input
        ref={inputRef} type="file" hidden
        accept={isVideo ? 'video/*,.mkv' : '.vtt,.srt,.txt,.json,text/vtt'}
        onChange={(e) => { const f = e.target.files?.[0]; if (f) onPick(f); e.target.value = '' }}
      />
    </>
  )
}

export function NewJobScreen({ templates, initialTemplateId, onCreateTemplate, onCancel, onStarted }) {
  const toast = useToast()
  const prefs = getSettings().defaults
  const [step, setStep] = useState(0)
  const [name, setName] = useState('')
  const [type, setType] = useState(JOB_TYPES[prefs.sessionType] ? prefs.sessionType : 'demo')
  const [sessionLabel, setSessionLabel] = useState('')
  const [detailLevel, setDetailLevel] = useState(DETAIL_LEVELS[prefs.detailLevel] ? prefs.detailLevel : 'standard')
  // A level picked here wins over a custom template's own detail option.
  const manualDetail = useRef(false)
  const [sessionCatalog, setSessionCatalog] = useState(null)
  const [intent, setIntent] = useState('')
  const [audience, setAudience] = useState('')
  const [templateId, setTemplateId] = useState(
    initialTemplateId || prefs.templateId || TYPE_TO_TEMPLATE[prefs.sessionType || 'demo'],
  )
  // An explicit template (from the Templates page or a saved default) sticks
  // even when the session type changes.
  const manualTpl = useRef(!!(initialTemplateId || prefs.templateId))
  const [tplEditorOpen, setTplEditorOpen] = useState(false)
  const [tplPreview, setTplPreview] = useState(null)
  const [video, setVideo] = useState(null) // { name, size, file, duration? }
  const [vtt, setVtt] = useState(null)
  const [uploadPct, setUploadPct] = useState(null) // null = not uploading
  const [creating, setCreating] = useState(false)
  const [glossary, setGlossary] = useState(prefs.glossary || '')
  const [budget, setBudget] = useState(prefs.budgetUsd ? String(prefs.budgetUsd) : '')
  const [visionTriage, setVisionTriage] = useState(!!prefs.visionTriage)
  const [system, setSystem] = useState(null)
  const [estimate, setEstimate] = useState(null)
  const [estimateError, setEstimateError] = useState(null)

  useEffect(() => { fetchSystem().then(setSystem).catch(() => {}) }, [])
  useEffect(() => { fetchSessionTypes().then(setSessionCatalog).catch(() => {}) }, [])
  const canTranscribe = !!system?.transcription?.available
  const canTriage = !!system?.features?.vision_triage
  const budgetUsd = Number.parseFloat(budget) > 0 ? Number.parseFloat(budget) : null

  /* Estimate the job's AI cost once the sources are known (step 3). */
  useEffect(() => {
    if (step !== 2 || !video) return undefined
    let alive = true
    setEstimateError(null)
    estimateNewJob({ transcript: vtt?.file, durationSeconds: video.duration, visionTriage: visionTriage && canTriage, detailLevel })
      .then((e) => alive && setEstimate(e))
      .catch((e) => alive && setEstimateError(e.message))
    return () => { alive = false }
  }, [step, video, vtt, visionTriage, canTriage, detailLevel])

  const template = templates.find((t) => t.id === templateId) || templates[0]

  const pickType = (key) => {
    setType(key)
    if (!manualTpl.current && TYPE_TO_TEMPLATE[key]) setTemplateId(TYPE_TO_TEMPLATE[key])
  }

  const pickTemplate = (id) => {
    manualTpl.current = true
    setTemplateId(id)
    const level = templateDetailLevel(templates.find((t) => t.id === id))
    if (level && !manualDetail.current) setDetailLevel(level)
  }

  const pickDetail = (level) => {
    manualDetail.current = true
    setDetailLevel(level)
  }

  const createdTemplate = (tpl) => {
    onCreateTemplate(tpl)
    setTplEditorOpen(false)
    manualTpl.current = true
    setTemplateId(tpl.id)
    toast(`Template "${tpl.name}" saved — also available on the Templates page.`, 'success')
  }

  const pickVideo = async (f) => {
    setVideo({ name: f.name, size: f.size, file: f })
    try {
      const url = URL.createObjectURL(f)
      const d = await getVideoDuration(url)
      URL.revokeObjectURL(url)
      setVideo((v) => (v && v.file === f ? { ...v, duration: d } : v))
    } catch { /* duration stays unknown */ }
  }

  const pickVtt = (f) => setVtt({ name: f.name, size: f.size, file: f })

  const sessionDescribed = type !== 'other' || sessionLabel.trim().length >= 3
  const stepValid = step === 0
    ? name.trim().length > 1 && template && sessionDescribed
    : step === 1 ? video && (vtt || canTranscribe) : true
  const focus = type === 'other' ? null : sessionCatalog?.session_types?.[type]?.focus

  const start = async () => {
    if (creating) return
    setCreating(true)
    setUploadPct(0)
    try {
      const tplFields = templateJobFields(template)
      const project = await uploadProject({
        video: video.file,
        transcript: vtt?.file || null,
        glossary: glossary.trim(),
        budgetUsd,
        visionTriage: visionTriage && canTriage,
        template: tplFields.template,
        name: name.trim(),
        purpose: intent.trim(),
        audience: audience.trim(),
        additionalInstructions: tplFields.additionalInstructions,
        sessionType: type,
        sessionLabel: sessionLabel.trim(),
        detailLevel,
      }, setUploadPct)
      onStarted({ project, type })
    } catch (e) {
      toast(`Upload failed: ${e.message}`, 'warn')
      setCreating(false)
      setUploadPct(null)
    }
  }

  return (
    <>
      <Topbar crumbs={[{ label: 'Documentation jobs', onClick: onCancel }, { label: 'New job' }]} />
      <div className="content">
        <div className="content-pad">
          <div className="wizard-wrap">
            <div className="stepper">
              {['Job details', 'Session sources', 'Review & start'].map((label, i) => (
                <React.Fragment key={label}>
                  {i > 0 && <span className={`step-line ${step > i - 1 ? 'done' : ''}`} />}
                  <div className={`step ${step === i ? 'active' : ''} ${step > i ? 'done' : ''}`}>
                    <span className="st-dot">{step > i ? <Check size={13} strokeWidth={3} /> : i + 1}</span>
                    <span className="st-label">{label}</span>
                  </div>
                </React.Fragment>
              ))}
            </div>

            <div className="card wizard-card">
              {step === 0 && (
                <>
                  <div className="wizard-title">What are we documenting?</div>
                  <div className="wizard-sub">Give the job a name, tell the agent what the documentation should achieve, and pick the template it writes into.</div>
                  <div className="wizard-grid">
                    <Field label="Job name">
                      <input className="input" autoFocus placeholder="e.g. Customer Portal — Onboarding Walkthrough" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
                    </Field>
                    <Field label="Session type" hint="what kind of recording is this?">
                      <div className="type-cards">
                        {SESSION_TYPE_ORDER.map((key) => (
                          <button key={key} className={`type-card ${type === key ? 'selected' : ''}`} onClick={() => pickType(key)}>
                            <SessionTypeIcon type={key} />
                            <span className="tc-name">{JOB_TYPES[key].label}</span>
                          </button>
                        ))}
                      </div>
                      {type === 'other' ? (
                        <div className="type-other">
                          <input
                            className="input"
                            autoFocus
                            placeholder="Describe the session, e.g. Vendor security assessment, sprint review, onboarding call"
                            value={sessionLabel}
                            onChange={(e) => setSessionLabel(e.target.value)}
                            maxLength={200}
                          />
                          <div className="type-focus">
                            <Target size={13} />
                            <span>
                              {sessionLabel.trim().length >= 3
                                ? <>The agent works out what documentation of a “{sessionLabel.trim()}” needs, together with your intent below.</>
                                : 'Say what kind of session this is. The agent uses it with your intent to decide what the document must cover.'}
                            </span>
                          </div>
                        </div>
                      ) : focus ? (
                        <div className="type-focus">
                          <Target size={13} />
                          <span><b>The agent makes sure it covers:</b> {focus}</span>
                        </div>
                      ) : null}
                    </Field>
                    <Field label="Documentation template" hint="the structure the final document follows">
                      <div className="tpl-picker">
                        {templates.map((t) => (
                          <button key={t.id} className={`tpl-pick-card ${templateId === t.id ? 'selected' : ''}`} onClick={() => pickTemplate(t.id)}>
                            <TemplateIcon tpl={t} size={28} iconSize={14} />
                            <span className="tpc-body">
                              <span className="tpc-name">{t.name}</span>
                              <span className="tpc-meta">
                                {t.sections.length ? `${t.sections.length} sections · ${t.figures.toLowerCase()}` : 'sections planned by the AI from your intent'}
                              </span>
                            </span>
                            {!t.builtIn && <span className="tpc-custom">custom</span>}
                            <a
                              className="tpc-peek"
                              onClick={(e) => { e.stopPropagation(); setTplPreview(t) }}
                            >preview</a>
                          </button>
                        ))}
                        <button className="tpl-pick-card new" onClick={() => setTplEditorOpen(true)}>
                          <span className="tpl-ic" style={{ width: 28, height: 28, color: 'var(--violet)', background: 'var(--violet-tint)' }}><Plus size={15} strokeWidth={2.4} /></span>
                          <span className="tpc-body">
                            <span className="tpc-name">New template</span>
                            <span className="tpc-meta">define your own structure — saved to Templates</span>
                          </span>
                        </button>
                      </div>
                    </Field>
                    <Field label="Documentation intent" hint="what should the final document capture?">
                      <textarea
                        className="textarea"
                        placeholder={`e.g. "${JOB_TYPES[type].example}"`}
                        value={intent}
                        onChange={(e) => setIntent(e.target.value)}
                        maxLength={600}
                      />
                    </Field>
                    <Field label="Level of detail" hint="how much the document covers">
                      <div className="detail-cards" role="radiogroup" aria-label="Level of detail">
                        {Object.entries(DETAIL_LEVELS).map(([key, level]) => (
                          <button
                            key={key}
                            role="radio"
                            aria-checked={detailLevel === key}
                            className={`detail-card ${detailLevel === key ? 'selected' : ''}`}
                            onClick={() => pickDetail(key)}
                          >
                            <span className="dc-name">{level.label}</span>
                            <span className="dc-sub">{level.summary}</span>
                          </button>
                        ))}
                      </div>
                    </Field>
                    <Field label="Intended audience" hint="optional — who reads this later?">
                      <input className="input" placeholder="e.g. Platform engineers" value={audience} onChange={(e) => setAudience(e.target.value)} maxLength={200} />
                    </Field>
                    <Field label="Glossary" hint="optional — names the transcript may get wrong">
                      <textarea
                        className="textarea mono-textarea"
                        placeholder={GLOSSARY_PLACEHOLDER}
                        value={glossary}
                        onChange={(e) => setGlossary(e.target.value)}
                        maxLength={8000}
                      />
                      <GlossaryHelp />
                    </Field>
                  </div>
                </>
              )}

              {step === 1 && (
                <>
                  <div className="wizard-title">Attach the session recording & transcript</div>
                  <div className="wizard-sub">
                    The transcript must carry timestamps — it anchors every proposed screenshot to the exact video moment.
                    {canTranscribe ? ' No transcript? Skip it and the server transcribes the audio.' : ''} The files upload to your Documentation Helper server when you start the analysis.
                  </div>
                  <div className="wizard-grid">
                    <Field label="Session recording">
                      <FileSlot kind="video" file={video} onPick={pickVideo} onClear={() => setVideo(null)} />
                    </Field>
                    <Field label="Transcript" hint={canTranscribe ? 'optional' : undefined}>
                      <FileSlot
                        kind="vtt" file={vtt} onPick={pickVtt} onClear={() => setVtt(null)}
                        optionalHint={canTranscribe
                          ? `Or leave this empty: ${system.transcription.model} transcribes the audio (≈ ${fmtUsd(system.transcription.per_minute_usd)}/min${video?.duration ? `, about ${fmtUsd((system.transcription.per_minute_usd || 0) * video.duration / 60)} for this recording` : ''})`
                          : null}
                      />
                    </Field>
                  </div>
                </>
              )}

              {step === 2 && (
                <>
                  <div className="wizard-title">Ready to analyze</div>
                  <div className="wizard-sub">Check the summary — the files upload to the backend, then the agent plans the document and proposes screenshot moments for your review. Nothing is final without you.</div>
                  <div className="review-summary">
                    <div className="rs-row"><span className="rs-k">Job</span><span className="rs-v">{name}<div className="sub">{sessionTypeLabel(type, sessionLabel.trim())}</div></span></div>
                    <div className="rs-row">
                      <span className="rs-k">Detail</span>
                      <span className="rs-v">{DETAIL_LEVELS[detailLevel].label}<div className="sub">{DETAIL_LEVELS[detailLevel].summary}</div></span>
                    </div>
                    <div className="rs-row">
                      <span className="rs-k">Template</span>
                      <span className="rs-v" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <TemplateIcon tpl={template} size={24} iconSize={12} /> {template.name}
                        <span className="sub" style={{ marginTop: 0 }}>
                          {template.sections.length ? `· ${template.sections.length} sections` : '· AI-planned sections'}
                        </span>
                      </span>
                    </div>
                    <div className="rs-row">
                      <span className="rs-k">Intent</span>
                      <span className="rs-v" style={{ fontWeight: 400, color: intent ? 'var(--text-1)' : 'var(--text-3)' }}>
                        {intent || 'No intent provided — the agent will document the session for clear future reuse.'}
                      </span>
                    </div>
                    <div className="rs-row">
                      <span className="rs-k">Recording</span>
                      <span className="rs-v">{video.name}<div className="sub">{fmtBytes(video.size)}{video.duration ? ` · ${fmtDuration(video.duration)}` : ''}</div></span>
                    </div>
                    <div className="rs-row">
                      <span className="rs-k">Transcript</span>
                      {vtt
                        ? <span className="rs-v">{vtt.name}<div className="sub">{fmtBytes(vtt.size)}</div></span>
                        : <span className="rs-v">Automatic transcription<div className="sub">{system?.transcription?.model} · {system?.transcription?.timestamps === 'segment' ? 'segment timestamps' : 'timed in short chunks'}</div></span>}
                    </div>
                    <div className="rs-row">
                      <span className="rs-k">Glossary</span>
                      <span className="rs-v" style={{ fontWeight: 400, color: glossary.trim() ? 'var(--text-1)' : 'var(--text-3)' }}>
                        {glossary.trim() ? `${glossaryTermCount(glossary)} term${glossaryTermCount(glossary) === 1 ? '' : 's'}` : 'None. Add product names on step 1 if the transcript misspells them.'}
                      </span>
                    </div>
                  </div>

                  <div className="ai-options">
                    <div className="ai-option">
                      <Coins size={16} />
                      <div className="ao-body">
                        <div className="ao-title">AI budget for this job</div>
                        <div className="ao-sub">The server refuses an AI step that would go over it. You can raise it later in the Cost tab.</div>
                      </div>
                      <div className="ao-control">
                        <span className="ao-prefix">$</span>
                        <input className="input" inputMode="decimal" placeholder="no limit" value={budget} onChange={(e) => setBudget(e.target.value.replace(/[^0-9.]/g, ''))} style={{ width: 96 }} />
                      </div>
                    </div>
                    {canTriage && (
                      <label className="ai-option clickable">
                        <ScanEye size={16} />
                        <div className="ao-body">
                          <div className="ao-title">Check screenshots with AI</div>
                          <div className="ao-sub">A low-detail image pass flags meeting video and empty screens and notes what each frame shows. Usually well under a cent per job.</div>
                        </div>
                        <input type="checkbox" checked={visionTriage} onChange={(e) => setVisionTriage(e.target.checked)} />
                      </label>
                    )}
                  </div>

                  <div className="estimate-box">
                    <div className="eb-head"><Coins size={14} /> Estimated AI cost</div>
                    {estimateError && <div className="eb-note">Could not estimate: {estimateError}</div>}
                    {!estimate && !estimateError && <div className="eb-note"><Spinner size={13} /> Estimating from the transcript…</div>}
                    {estimate && (
                      <>
                        <div className="eb-grid">
                          <div><span>Plan & screenshots</span><b>{fmtUsd(estimate.plan_usd)}</b></div>
                          <div><span>First draft (total)</span><b>{fmtUsd(estimate.first_draft_usd)}</b></div>
                          <div><span>Each copilot change</span><b>≈ {fmtUsd(estimate.per_revision_usd)}</b></div>
                        </div>
                        {budgetUsd != null && estimate.first_draft_usd != null && estimate.first_draft_usd > budgetUsd && (
                          <div className="eb-warn"><AlertTriangle size={13} /> The first draft is estimated above your {fmtUsd(budgetUsd)} budget, so drafting would be refused.</div>
                        )}
                        <div className="eb-note">Estimate: {estimate.basis}. Rates as of {estimate.pricing_as_of}.</div>
                      </>
                    )}
                  </div>
                  {uploadPct != null && (
                    <div style={{ marginTop: 16, display: 'flex', alignItems: 'center', gap: 12 }}>
                      <Progress value={uploadPct} style={{ flex: 1 }} tone={uploadPct >= 100 ? 'green' : ''} />
                      <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-2)', whiteSpace: 'nowrap' }}>
                        {uploadPct >= 100 ? 'Upload complete — creating the job…' : `Uploading ${Math.round(uploadPct)}%`}
                      </span>
                    </div>
                  )}
                </>
              )}

              <div className="wizard-foot">
                <Button variant="ghost" icon={ArrowLeft} disabled={creating} onClick={() => (step === 0 ? onCancel() : setStep(step - 1))}>
                  {step === 0 ? 'Cancel' : 'Back'}
                </Button>
                {step < 2 ? (
                  <Button variant="primary" disabled={!stepValid} onClick={() => setStep(step + 1)}>
                    Continue <ArrowRight size={15} />
                  </Button>
                ) : (
                  <Button variant="ai" size="lg" icon={creating ? undefined : Sparkles} disabled={creating} onClick={start}>
                    {creating ? <><Spinner size={15} /> Uploading…</> : 'Upload & start analysis'}
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {tplEditorOpen && (
        <TemplateEditorModal onSave={createdTemplate} onClose={() => setTplEditorOpen(false)} />
      )}
      {tplPreview && (
        <TemplatePreviewModal
          tpl={tplPreview}
          onClose={() => setTplPreview(null)}
          onUse={() => { pickTemplate(tplPreview.id); setTplPreview(null) }}
        />
      )}
    </>
  )
}

/* ============================================================
   Analyzing screen — live progress from the backend pipeline
   ============================================================ */
const FAILED_HINT = 'The uploaded transcript may be missing timestamps, or the AI provider/ffmpeg may be misconfigured on the server.'

export function AnalyzingScreen({ job, project, onDone, onEditorReady, onRetry, onCancel }) {
  const status = project.status
  const failed = status === 'failed'
  const doneRef = useRef(false)

  /* Analysis finished -> hand off (plan review normally, editor if a draft already exists) */
  useEffect(() => {
    if (doneRef.current) return
    if (status === 'plan_review' || status === 'needs_review') {
      doneRef.current = true
      const t = setTimeout(onDone, 700)
      return () => clearTimeout(t)
    }
    if (['draft_review', 'draft_ready', 'complete'].includes(status)) {
      doneRef.current = true
      onEditorReady()
    }
  }, [status, onDone, onEditorReady])

  const stages = project.analysis_trace?.stages || []
  const totalStages = stages.length || 1
  const completedStages = stages.filter((s) => s.status === 'complete').length
  const activeStage = stages.find((s) => s.status === 'in_progress')
  const pct = failed ? 100 : Math.min(100, ((completedStages + (activeStage ? 0.5 : 0)) / totalStages) * 100)

  const logLines = stages
    .filter((s) => s.status !== 'pending')
    .map((s) => ({ label: s.label, text: s.summary, status: s.status }))

  return (
    <>
      <Topbar crumbs={[{ label: 'Documentation jobs', onClick: onCancel }, { label: job.name }, { label: failed ? 'Failed' : 'Analyzing' }]} />
      <div className="content">
        <div className="analyze-wrap">
          <div className="card analyze-card">
            <div className="analyze-head">
              <div className="ai-orb" style={failed ? { background: 'var(--red-tint)', color: 'var(--red)' } : undefined}>
                {failed ? <AlertTriangle size={19} strokeWidth={2.1} /> : <Wand2 size={19} strokeWidth={2.1} />}
              </div>
              <div>
                <div className="analyze-title">{failed ? 'Analysis failed' : 'Agent is analyzing the session'}</div>
                <div className="analyze-sub">{job.name} · following the “{job.templateName}” template</div>
              </div>
            </div>

            {failed ? (
              <div style={{ marginTop: 16, background: 'var(--red-tint)', border: '1px solid var(--red-border)', borderRadius: 10, padding: '12px 14px', fontSize: 13, color: 'var(--red-strong)', lineHeight: 1.55 }}>
                <b>{project.error || 'The analysis pipeline reported an error.'}</b>
                <div style={{ color: 'var(--text-2)', marginTop: 6 }}>{FAILED_HINT}</div>
              </div>
            ) : (
              <Progress value={pct} style={{ marginTop: 14 }} />
            )}

            <div className="analyze-steps">
              {stages.map((s) => (
                <div key={s.id} className={`a-step ${s.status === 'complete' ? 'done' : s.status === 'in_progress' ? 'running' : ''}`}>
                  <span className="as-ic">
                    {s.status === 'complete'
                      ? <CheckCircle2 size={17} style={{ color: 'var(--green)' }} />
                      : s.status === 'failed'
                        ? <X size={16} style={{ color: 'var(--red)' }} />
                        : s.status === 'in_progress'
                          ? <Spinner size={15} className="" />
                          : <span style={{ width: 7, height: 7, borderRadius: 99, background: 'var(--border-strong)', display: 'inline-block' }} />}
                  </span>
                  <span className="as-name">{s.label}</span>
                  <span className="as-detail">{s.status === 'pending' ? '' : s.summary}</span>
                </div>
              ))}
              {!stages.length && (
                <div className="a-step running">
                  <span className="as-ic"><Spinner size={15} className="" /></span>
                  <span className="as-name">Queued on the server</span>
                  <span className="as-detail">Waiting for the analysis pipeline to pick this job up…</span>
                </div>
              )}
            </div>

            {logLines.length > 0 && !failed && (
              <div className="analyze-log">
                {logLines.slice(-6).map((l, i) => (
                  <div className="log-line" key={l.label + i}>
                    <span className="t">{l.status === 'complete' ? '✓' : '…'}</span>
                    <span><b>{l.label}</b> — {l.text}</span>
                  </div>
                ))}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 16 }}>
              <span style={{ fontSize: 12, color: 'var(--text-3)' }}>
                {failed ? 'Fix the input or server configuration, then retry.' : "You'll review every proposed moment before anything is written."}
              </span>
              <div style={{ display: 'flex', gap: 8 }}>
                {failed && <Button variant="primary" size="sm" icon={RefreshCw} onClick={onRetry}>Retry analysis</Button>}
                <Button variant="ghost" size="sm" onClick={onCancel}>{failed ? 'Back to jobs' : 'Run in background'}</Button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
