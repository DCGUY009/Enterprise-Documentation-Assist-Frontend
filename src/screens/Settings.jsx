import React, { useEffect, useState } from 'react'
import {
  Save, Video, Cloud, BookOpen, RefreshCw, Cpu, CheckCircle2, XCircle, AlertTriangle,
  HardDrive, Wand2, Keyboard, ExternalLink, Github,
} from 'lucide-react'
import { Topbar } from '../components/shell.jsx'
import { Button, Badge, Avatar, Field, Modal, Spinner, useToast } from '../components/ui.jsx'
import { JOB_TYPES, SESSION_TYPE_ORDER } from '../data/mock.js'
import { DETAIL_LEVELS } from '../data/templates.js'
import { fetchSystem, api, API_BASE } from '../lib/api.js'
import { useSettings, updateSettings } from '../lib/settings.js'
import { fmtBytes } from '../lib/utils.js'

function SettingRow({ title, sub, children }) {
  return (
    <div className="setting-row">
      <div style={{ minWidth: 0 }}>
        <div className="sr-title">{title}</div>
        {sub && <div className="sr-sub">{sub}</div>}
      </div>
      <div className="sr-control">{children}</div>
    </div>
  )
}

function StatusBadge({ ok, okLabel = 'Available', badLabel = 'Missing', warn = false }) {
  if (ok) return <Badge tone="green"><CheckCircle2 size={11} /> {okLabel}</Badge>
  return <Badge tone={warn ? 'amber' : 'red'}>{warn ? <AlertTriangle size={11} /> : <XCircle size={11} />} {badLabel}</Badge>
}

const PROVIDER_LABELS = {
  mock: 'Mock (deterministic heuristics — no AI calls)',
  openai: 'OpenAI',
  azure_openai: 'Azure OpenAI',
}

function WorkspaceGlossary({ value, onSave }) {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-end', width: 340 }}>
      <textarea
        className="textarea mono-textarea"
        style={{ minHeight: 84, width: '100%' }}
        placeholder={'CipherTrust Manager\nN8 N -> n8n'}
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={8000}
      />
      <Button size="sm" variant="secondary" disabled={text === value} onClick={() => onSave(text)}>Save glossary</Button>
    </div>
  )
}

function BudgetDefault({ value, onSave }) {
  const [text, setText] = useState(value ? String(value) : '')
  const parsed = Number.parseFloat(text)
  const next = parsed > 0 ? parsed : null
  return (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
      <span className="ao-prefix">$</span>
      <input className="input" style={{ width: 90 }} inputMode="decimal" placeholder="no limit" value={text} onChange={(e) => setText(e.target.value.replace(/[^0-9.]/g, ''))} />
      <Button size="sm" variant="secondary" disabled={next === (value || null)} onClick={() => onSave(next)}>Save</Button>
    </div>
  )
}

export function SettingsScreen({ templates }) {
  const toast = useToast()
  const settings = useSettings()

  /* profile edits are staged locally until Save */
  const [name, setName] = useState(settings.profile.name)
  const [email, setEmail] = useState(settings.profile.email)
  const [wsName, setWsName] = useState(settings.workspaceName)
  const profileDirty =
    name !== settings.profile.name || email !== settings.profile.email || wsName !== settings.workspaceName

  const saveProfile = () => {
    updateSettings({ profile: { name: name.trim() || 'You', email: email.trim() }, workspaceName: wsName.trim() })
    toast('Profile saved — it now appears on your jobs and templates.', 'success')
  }

  /* live backend diagnostics */
  const [system, setSystem] = useState(null)
  const [sysError, setSysError] = useState(null)
  const [sysLoading, setSysLoading] = useState(true)

  const loadSystem = async () => {
    setSysLoading(true)
    try {
      await api('/health')
      setSystem(await fetchSystem())
      setSysError(null)
    } catch (e) {
      setSysError(e.message || 'unreachable')
    } finally {
      setSysLoading(false)
    }
  }
  useEffect(() => { void loadSystem() }, [])

  const setDefaults = (patch, message) => {
    updateSettings({ defaults: patch })
    toast(message, 'success')
  }

  const llm = system?.llm
  const integrationsRoadmap = [
    { name: 'Microsoft Teams', desc: 'Pull recordings & transcripts straight from meetings', icon: Video },
    { name: 'Zoom', desc: 'Import cloud recordings with audio transcripts', icon: Video },
    { name: 'SharePoint', desc: 'Publish exported documents to a site library', icon: Cloud },
    { name: 'Confluence', desc: 'Push drafts as Confluence pages', icon: BookOpen },
  ]

  return (
    <>
      <Topbar crumbs={[{ label: 'Organization' }, { label: 'Settings' }]} />
      <div className="content">
        <div className="content-pad" style={{ maxWidth: 860 }}>
          <div className="page-head">
            <div>
              <div className="page-title">Settings</div>
              <div className="page-sub">Your profile, new-job defaults, and what's running on the Documentation Helper server.</div>
            </div>
          </div>

          <div className="settings-stack">
            {/* ---------- profile (stored in this browser, used across the UI) ---------- */}
            <div className="card settings-card">
              <div className="sc-title-row">
                <div className="sc-title">Profile & workspace</div>
                <Avatar name={name || 'You'} size={32} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                <Field label="Your name" hint="shown as the owner on jobs and author on templates">
                  <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
                </Field>
                <Field label="Email">
                  <input className="input" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={120} />
                </Field>
                <Field label="Workspace name">
                  <input className="input" value={wsName} onChange={(e) => setWsName(e.target.value)} maxLength={80} />
                </Field>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 14 }}>
                <span style={{ fontSize: 11.5, color: 'var(--text-3)' }}>Stored in this browser — the backend is a single-user service without accounts yet.</span>
                <Button variant="primary" size="sm" icon={Save} disabled={!profileDirty} onClick={saveProfile}>Save changes</Button>
              </div>
            </div>

            {/* ---------- new-job defaults (pre-fill the wizard) ---------- */}
            <div className="card settings-card">
              <div className="sc-title">New job defaults</div>
              <SettingRow title="Default session type" sub="Pre-selected in the wizard; each type suggests a matching template.">
                <select
                  className="select"
                  style={{ width: 250 }}
                  value={JOB_TYPES[settings.defaults.sessionType] ? settings.defaults.sessionType : 'demo'}
                  onChange={(e) => setDefaults({ sessionType: e.target.value }, `New jobs default to “${JOB_TYPES[e.target.value].label}”.`)}
                >
                  {SESSION_TYPE_ORDER.map((key) => <option key={key} value={key}>{JOB_TYPES[key].label}</option>)}
                </select>
              </SettingRow>
              <SettingRow title="Default level of detail" sub="Concise keeps only the important things; Detailed covers every step, example and caveat. Each job can change it in the wizard or during review.">
                <div className="seg">
                  {Object.entries(DETAIL_LEVELS).map(([key, level]) => (
                    <button
                      key={key}
                      className={(settings.defaults.detailLevel || 'standard') === key ? 'active' : ''}
                      title={level.summary}
                      onClick={() => setDefaults({ detailLevel: key }, `New jobs default to ${level.label.toLowerCase()} documentation.`)}
                    >
                      {level.label}
                    </button>
                  ))}
                </div>
              </SettingRow>
              <SettingRow title="Default template" sub="Overrides the session-type suggestion when set.">
                <select
                  className="select"
                  style={{ width: 250 }}
                  value={settings.defaults.templateId || ''}
                  onChange={(e) => {
                    const id = e.target.value || null
                    const tpl = templates.find((t) => t.id === id)
                    setDefaults({ templateId: id }, id ? `New jobs default to “${tpl?.name}”.` : 'New jobs follow the session-type suggestion.')
                  }}
                >
                  <option value="">Match the session type (automatic)</option>
                  {templates.map((t) => <option key={t.id} value={t.id}>{t.name}{t.builtIn ? '' : ' (custom)'}</option>)}
                </select>
              </SettingRow>
              <SettingRow title="Workspace glossary" sub="Pre-filled into every new job: product names, acronyms and people the transcript gets wrong. Use “heard as -> correct” to fix spellings.">
                <WorkspaceGlossary
                  value={settings.defaults.glossary || ''}
                  onSave={(glossary) => setDefaults({ glossary }, glossary.trim() ? 'Workspace glossary saved for new jobs.' : 'Workspace glossary cleared.')}
                />
              </SettingRow>
              <SettingRow title="Default AI budget per job" sub="New jobs start with this cap; the server refuses AI steps that would exceed it. Leave empty for no limit.">
                <BudgetDefault
                  value={settings.defaults.budgetUsd}
                  onSave={(budgetUsd) => setDefaults({ budgetUsd }, budgetUsd ? `New jobs default to a ${budgetUsd} AI budget.` : 'New jobs have no AI budget limit.')}
                />
              </SettingRow>
              <SettingRow title="Check screenshots with AI by default" sub="Low-detail image pass on new jobs that flags meeting video and empty screens (OpenAI provider; usually well under a cent per job).">
                <div className="seg">
                  {[[true, 'On'], [false, 'Off']].map(([on, label]) => (
                    <button
                      key={label}
                      className={!!settings.defaults.visionTriage === on ? 'active' : ''}
                      onClick={() => setDefaults({ visionTriage: on }, on ? 'New jobs will check screenshots with AI.' : 'New jobs skip the AI screenshot check.')}
                    >{label}</button>
                  ))}
                </div>
              </SettingRow>
              <SettingRow title="Human review before generation" sub="Every proposed screenshot needs your decision before the AI writes — core to the workflow, enforced by the server.">
                <Badge tone="green"><CheckCircle2 size={11} /> Always on</Badge>
              </SettingRow>
            </div>

            {/* ---------- backend & AI engine (live from GET /system) ---------- */}
            <div className="card settings-card">
              <div className="sc-title-row">
                <div className="sc-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Cpu size={16} style={{ color: 'var(--primary)' }} /> Backend & AI engine
                </div>
                <Button variant="secondary" size="sm" icon={RefreshCw} disabled={sysLoading} onClick={loadSystem}>
                  {sysLoading ? 'Checking…' : 'Refresh'}
                </Button>
              </div>

              {sysError ? (
                <div style={{ background: 'var(--red-tint)', border: '1px solid var(--red-border)', borderRadius: 10, padding: '11px 14px', fontSize: 12.5, color: 'var(--red-strong)' }}>
                  Could not reach the backend at <code>{API_BASE}</code>: {sysError}
                </div>
              ) : sysLoading && !system ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 0', color: 'var(--text-3)', fontSize: 12.5 }}>
                  <Spinner size={16} /> Reading server diagnostics…
                </div>
              ) : system && (
                <>
                  <SettingRow title="Backend" sub={`Enterprise Documentation Helper API v${system.version}`}>
                    <StatusBadge ok okLabel="Connected" />
                  </SettingRow>
                  <SettingRow
                    title="AI provider"
                    sub={
                      llm.provider === 'openai'
                        ? `Planning: ${llm.planning_model} · Authoring: ${llm.authoring_model}`
                        : llm.provider === 'azure_openai'
                          ? `Deployment: ${llm.deployment || 'not set'}`
                          : 'Transcript heuristics propose moments — useful for trying the workflow without API keys.'
                    }
                  >
                    <span style={{ display: 'inline-flex', gap: 7, alignItems: 'center' }}>
                      <Badge tone={llm.provider === 'mock' ? 'gray' : 'violet'}><Wand2 size={11} /> {PROVIDER_LABELS[llm.provider] || llm.provider}</Badge>
                      {llm.provider !== 'mock' && (
                        <StatusBadge ok={llm.configured} okLabel="Ready" badLabel="API key missing" warn />
                      )}
                    </span>
                  </SettingRow>
                  <SettingRow title="Screenshot capture (ffmpeg)" sub="Extracts the exact video frame for every reviewed moment.">
                    <StatusBadge ok={system.tools.ffmpeg} />
                  </SettingRow>
                  <SettingRow title="PDF export (LibreOffice)" sub="Converts the generated Word document to PDF on the server.">
                    <StatusBadge ok={system.tools.libreoffice} />
                  </SettingRow>
                  <SettingRow title="Scene-change detection" sub="Finds where the recorded screen changes (local ffmpeg, no AI cost) so the planner can time screenshots on settled screens.">
                    <Badge tone={system.features.visual_scene_detection ? 'blue' : 'gray'}>{system.features.visual_scene_detection ? 'Enabled' : 'Disabled'}</Badge>
                  </SettingRow>
                  <SettingRow title="Screenshot coverage" sub="Adds moments the plan missed: where the speaker points at the screen, the result of a narrated action, and new screens that stay up. You still approve each one.">
                    <Badge tone={system.features.screenshot_coverage ? 'blue' : 'gray'}>{system.features.screenshot_coverage ? 'Enabled' : 'Disabled'}</Badge>
                  </SettingRow>
                  {system.pricing && llm.provider !== 'mock' && (
                    <SettingRow
                      title="Cost tracking"
                      sub={
                        Object.entries(system.pricing.configured || {})
                          .map(([role, c]) => {
                            const rate = system.pricing.rates?.[String(c.model).toLowerCase()]
                            return `${role}: ${c.model} ${rate ? `($${rate.input} in / $${rate.output} out per 1M tokens)` : '(no rate — set MODEL_PRICING_JSON)'}`
                          })
                          .join(' · ') + ` · rates as of ${system.pricing.as_of}`
                      }
                    >
                      <StatusBadge
                        ok={Object.values(system.pricing.configured || {}).every((c) => c.priced) && !system.pricing.override_error}
                        okLabel="Priced"
                        badLabel={system.pricing.override_error ? 'Pricing config error' : 'Rate missing'}
                        warn
                      />
                    </SettingRow>
                  )}
                  <SettingRow title="Crop to the shared screen" sub="Detects the meeting layout and removes the participant strip and name labels from screenshots. You can switch it off per job.">
                    <Badge tone={system.features.auto_crop ? 'blue' : 'gray'}>{system.features.auto_crop ? 'Enabled' : 'Disabled'}</Badge>
                  </SettingRow>
                  <SettingRow
                    title="Automatic transcription"
                    sub={system.transcription?.available
                      ? `Recordings without a transcript are transcribed with ${system.transcription.model} (${system.transcription.timestamps === 'segment' ? 'segment timestamps' : 'timed in short chunks'}, ≈ ${system.transcription.per_minute_usd}/min).`
                      : 'Needs the OpenAI provider with an API key. Until then, upload a timestamped transcript.'}
                  >
                    <StatusBadge ok={!!system.transcription?.available} okLabel="Available" badLabel="Unavailable" warn />
                  </SettingRow>
                  <SettingRow title="AI screenshot check" sub="Optional per-job pass that flags meeting video and empty screens using low-detail images.">
                    <StatusBadge ok={!!system.features.vision_triage} okLabel="Available" badLabel="Needs OpenAI" warn />
                  </SettingRow>
                  <SettingRow title="Semantic frame review" sub="Lets the AI visually verify candidate frames (extra vision calls).">
                    <Badge tone={system.features.visual_review ? 'blue' : 'gray'}>{system.features.visual_review ? 'Enabled' : 'Disabled'}</Badge>
                  </SettingRow>
                  <div style={{ fontSize: 11.5, color: 'var(--text-3)', marginTop: 10 }}>
                    These are configured on the server via <code>.env</code> (LLM_PROVIDER, model names, tool paths) — see the repository README.
                  </div>
                </>
              )}
            </div>

            {/* ---------- storage ---------- */}
            {system && (
              <div className="card settings-card">
                <div className="sc-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <HardDrive size={16} style={{ color: 'var(--primary)' }} /> Server storage
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
                  {[
                    { k: 'Documentation jobs', v: system.storage.jobs },
                    { k: 'Completed & exported', v: system.storage.completed },
                    { k: 'Recordings, frames & exports', v: fmtBytes(system.storage.data_bytes) },
                  ].map(({ k, v }) => (
                    <div key={k} style={{ border: '1px solid var(--border)', borderRadius: 10, padding: '12px 14px' }}>
                      <div style={{ fontSize: 20, fontWeight: 700, letterSpacing: '-0.02em' }}>{v}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-3)', marginTop: 2 }}>{k}</div>
                    </div>
                  ))}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-3)', marginTop: 12 }}>
                  Everything lives in the backend's data directory on the server. This build has no authentication — keep it on a trusted network.
                </div>
              </div>
            )}

            {/* ---------- integrations roadmap (honest: nothing is connected) ---------- */}
            <div className="card settings-card">
              <div className="sc-title">Integrations</div>
              <div className="integration-grid">
                {integrationsRoadmap.map((it) => (
                  <div key={it.name} className="integration-card" style={{ opacity: 0.8 }}>
                    <span className="tpl-ic" style={{ width: 34, height: 34, background: 'var(--surface-3)', color: 'var(--text-2)' }}><it.icon size={16} /></span>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{it.name}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-3)', lineHeight: 1.4 }}>{it.desc}</div>
                    </div>
                    <Badge tone="gray">Planned</Badge>
                  </div>
                ))}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-3)', marginTop: 12 }}>
                On the roadmap — today, upload the recording and transcript exported from your meeting tool.
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}

/* ============================================================
   Help & support
   ============================================================ */
const SHORTCUTS = [
  { keys: 'Space / K', does: 'Play or pause the recording' },
  { keys: '← / →', does: 'Skip back / forward 5 seconds' },
  { keys: 'M', does: 'Mute / unmute' },
  { keys: 'Click a transcript line', does: 'Jump the video to that exact sentence' },
  { keys: 'Mark this frame', does: 'Pause and propose the current frame as a moment' },
  { keys: 'Click any paragraph (editor)', does: 'Edit it inline — changes save to the server automatically' },
  { keys: 'Enter (copilot)', does: 'Send the revision request · Shift+Enter for a new line' },
]

export function HelpScreen({ onNewJob }) {
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const apiDocsUrl = `${window.location.protocol}//${window.location.hostname}:8000/docs`

  const faqs = [
    {
      q: 'How does DocPilot decide which moments to screenshot?',
      a: 'The planning model reads your full transcript against your stated intent and proposes a section outline plus transcript-grounded video moments — each with a rationale and the exact lines being said. The server captures one real frame per proposal with ffmpeg. Nothing is written until you approve, remove, move or add moments.',
    },
    {
      q: 'What do I need to upload?',
      a: 'A session recording (MP4/WebM/MOV/MKV) and its timestamped transcript — WebVTT or SRT as exported by Teams and Zoom, or timestamped TXT/JSON. Plain text without timestamps is rejected because screenshots could not be anchored to the video. Both files upload to your Documentation Helper server when the analysis starts.',
    },
    {
      q: 'Can I change screenshots after the document is generated?',
      a: 'Yes — “Revisit moments” in the editor. Accept, remove or add moments and regenerate: the server re-authors only the affected sections, keeping your manual edits elsewhere, then you export again.',
    },
    {
      q: 'What are templates and when do they apply?',
      a: 'The four built-ins (purpose-led, step-by-step, SOP, troubleshooting) come from the server and steer how the AI plans the document. Custom templates are yours: their section skeleton, tone and detail level are handed to the planning model as instructions. They are stored in this browser and available on every new job.',
    },
    {
      q: 'How do exports work?',
      a: 'One export run on the server rebuilds the document from your reviewed markers and produces both a real .docx (with every approved screenshot embedded) and a PDF converted through LibreOffice. Download them from the editor’s success screen, or later from the job and the Insights page. Timestamps and transcript evidence stay internal.',
    },
    {
      q: 'Where does my data live — and is it secure?',
      a: 'Recordings, transcripts, screenshots, drafts and exports are stored in the backend’s data directory on your server; nothing goes anywhere except to your configured AI provider for planning and writing. This is a single-user build without authentication — run it on a trusted network and don’t expose it publicly yet.',
    },
    {
      q: 'The analysis failed — what do I check?',
      a: 'Open the job to see the failing stage and the server’s error. The usual causes: the transcript has no timestamps, the AI provider key is missing or wrong (check Settings → Backend & AI engine), or ffmpeg/LibreOffice are not available on the server.',
    },
  ]

  return (
    <>
      <Topbar crumbs={[{ label: 'Organization' }, { label: 'Help & support' }]} />
      <div className="content">
        <div className="content-pad" style={{ maxWidth: 860 }}>
          <div className="page-head">
            <div>
              <div className="page-title">Help & support</div>
              <div className="page-sub">How DocPilot works, and where to go when it doesn't.</div>
            </div>
          </div>

          <div className="help-cards">
            <button className="help-card card" onClick={onNewJob}>
              <span className="hc-emoji">🚀</span>
              <span className="hc-title">Start a job</span>
              <span className="hc-sub">The fastest tour is doing it — upload a short recording and its transcript.</span>
            </button>
            <button className="help-card card" onClick={() => setShortcutsOpen(true)}>
              <span className="hc-emoji"><Keyboard size={22} style={{ color: 'var(--primary)' }} /></span>
              <span className="hc-title">Keyboard shortcuts</span>
              <span className="hc-sub">Player and editor controls for fast review.</span>
            </button>
            <a className="help-card card" href={apiDocsUrl} target="_blank" rel="noreferrer" style={{ textDecoration: 'none', color: 'inherit' }}>
              <span className="hc-emoji"><ExternalLink size={22} style={{ color: 'var(--primary)' }} /></span>
              <span className="hc-title">API documentation</span>
              <span className="hc-sub">The FastAPI backend's interactive docs — everything this UI calls.</span>
            </a>
          </div>

          <div className="card" style={{ padding: '8px 20px', marginTop: 18 }}>
            {faqs.map((f, i) => (
              <details key={i} className="faq-item" open={i === 0}>
                <summary>{f.q}</summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>

          <div className="proto-note">
            DocPilot UI · backed by the Enterprise Documentation Helper API — provider and tool status live in{' '}
            <b>Settings</b> ·{' '}
            <a href="https://github.com/DCGUY009/Enterprise-Documentation-Assist-Frontend/issues" target="_blank" rel="noreferrer" style={{ color: 'var(--primary)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Github size={12} /> report an issue
            </a>
          </div>
        </div>
      </div>

      {shortcutsOpen && (
        <Modal
          title="Keyboard shortcuts"
          sub="Available in the moment review player and the document editor."
          onClose={() => setShortcutsOpen(false)}
          width={520}
          footer={<Button variant="primary" onClick={() => setShortcutsOpen(false)}>Got it</Button>}
        >
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {SHORTCUTS.map((s) => (
              <div key={s.keys} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '8px 0', borderTop: '1px solid var(--border)' }}>
                <code style={{ flex: '0 0 210px', fontSize: 12, fontWeight: 600, color: 'var(--primary)' }}>{s.keys}</code>
                <span style={{ fontSize: 12.5, color: 'var(--text-2)' }}>{s.does}</span>
              </div>
            ))}
          </div>
        </Modal>
      )}
    </>
  )
}
