import React, { useMemo, useState } from 'react'
import {
  Plus, Search, MonitorPlay, ChevronRight,
  FileCheck2, Clock3, CircleDashed, Video, FileText, FolderOpen, AlertTriangle, Eye,
} from 'lucide-react'
import { Topbar } from '../components/shell.jsx'
import { Button, Badge, Avatar, Progress, Spinner } from '../components/ui.jsx'
import { JOB_TYPES, STAGE_META, sessionTypeLabel } from '../data/mock.js'
import { TYPE_ICONS } from '../components/SessionType.jsx'
import { useSettings } from '../lib/settings.js'
import { relTime } from '../lib/utils.js'
import { costOf, fmtUsd } from '../lib/cost.js'


function StatCard({ icon: Icon, label, value, note, color, bg }) {
  return (
    <div className="card stat-card">
      <span className="s-label">{label}</span>
      <span className="s-value">{value}</span>
      {note && <span className="s-note" dangerouslySetInnerHTML={{ __html: note }} />}
      <span className="stat-icon" style={{ color, background: bg }}><Icon size={17} strokeWidth={2.1} /></span>
    </div>
  )
}

function MomentsCell({ job, project }) {
  const candidates = project?.candidates || []
  const accepted = candidates.filter((c) => c.status === 'approved' || c.status === 'approved_with_changes').length
  if (job.stage === 'analyzing' || job.stage === 'failed') return <span style={{ color: 'var(--text-3)' }}>—</span>
  if (job.stage === 'completed') return <span style={{ color: 'var(--text-2)', fontWeight: 500 }}>{accepted} figures</span>
  if (['generating', 'draft', 'exporting'].includes(job.stage)) {
    return <span style={{ color: 'var(--text-2)', fontWeight: 500 }}>{accepted} accepted</span>
  }
  const total = candidates.length
  const done = candidates.filter((c) => c.status !== 'suggested').length
  return (
    <div className="mini-progress">
      <Progress value={(done / Math.max(1, total)) * 100} tone={done === total && total > 0 ? 'green' : ''} />
      <span>{done}/{total}</span>
    </div>
  )
}

function CostCell({ project }) {
  const cost = costOf(project)
  if (!cost) return <span style={{ color: 'var(--text-3)' }} title="Not recorded: this job predates cost tracking">—</span>
  return (
    <span
      style={{ color: 'var(--text-2)', fontWeight: 500, fontVariantNumeric: 'tabular-nums' }}
      title={`First draft ${fmtUsd(cost.first_draft.cost_usd)} · changes ${fmtUsd(cost.changes.cost_usd)} (${cost.changes.revisions} revision${cost.changes.revisions === 1 ? '' : 's'})`}
    >
      {fmtUsd(cost.total.cost_usd)}
    </span>
  )
}

const fileExt = (name) => {
  const m = /\.([A-Za-z0-9]+)$/.exec(name || '')
  return m ? m[1].toUpperCase() : 'FILE'
}

export function JobsScreen({ jobs, projects, loaded, loadError, onRetryLoad, onNewJob, onOpenJob }) {
  const { profile } = useSettings()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')

  const filtered = useMemo(() => {
    let list = jobs
    if (filter === 'review') list = list.filter((j) => j.stage === 'review' || j.stage === 'failed')
    if (filter === 'progress') list = list.filter((j) => ['analyzing', 'generating', 'draft', 'exporting'].includes(j.stage))
    if (filter === 'done') list = list.filter((j) => j.stage === 'completed')
    if (query.trim()) list = list.filter((j) => j.name.toLowerCase().includes(query.trim().toLowerCase()))
    return list
  }, [jobs, filter, query])

  const stats = useMemo(() => {
    const completed = jobs.filter((j) => j.stage === 'completed')
    const weekAgo = Date.now() - 7 * 24 * 3600 * 1000
    return {
      completed: completed.length,
      completedThisWeek: completed.filter((j) => j.updatedAt >= weekAgo).length,
      review: jobs.filter((j) => j.stage === 'review').length,
      active: jobs.filter((j) => j.stage !== 'completed').length,
      failed: jobs.filter((j) => j.stage === 'failed').length,
    }
  }, [jobs])

  return (
    <>
      <Topbar
        crumbs={[{ label: 'Workspace' }, { label: 'Documentation jobs' }]}
        right={<Button variant="primary" icon={Plus} onClick={onNewJob}>New documentation job</Button>}
      />
      <div className="content">
        <div className="content-pad">
          <div className="page-head">
            <div>
              <div className="page-title">Documentation jobs</div>
              <div className="page-sub">Turn session recordings into reviewed, publish-ready documentation — you stay in the loop at every step.</div>
            </div>
          </div>

          {loadError && (
            <div style={{ background: 'var(--red-tint)', border: '1px solid var(--red-border)', borderRadius: 10, padding: '11px 14px', marginBottom: 16, display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, color: 'var(--red-strong)' }}>
              <AlertTriangle size={16} style={{ flexShrink: 0 }} />
              <span style={{ flex: 1 }}>Could not reach the Documentation Helper backend: {loadError}</span>
              <Button size="sm" variant="secondary" onClick={onRetryLoad}>Retry</Button>
            </div>
          )}

          <div className="stats-row">
            <StatCard icon={FileCheck2} label="Docs exported" value={String(stats.completed)} note={stats.completedThisWeek ? `<b>+${stats.completedThisWeek}</b> this week` : 'DOCX + PDF on the server'} color="#15903f" bg="var(--green-tint)" />
            <StatCard icon={Eye} label="Waiting on your review" value={String(stats.review)} note="markers to approve" color="#b45309" bg="var(--amber-bg)" />
            <StatCard icon={CircleDashed} label="Active jobs" value={String(stats.active)} note="across your workspace" color="#0b6dcb" bg="var(--blue-tint)" />
            <StatCard icon={Clock3} label="Needs attention" value={String(stats.failed)} note={stats.failed ? 'open the job to retry' : 'no failed runs'} color={stats.failed ? '#b42318' : '#4f46e5'} bg={stats.failed ? 'var(--red-tint)' : 'var(--primary-tint)'} />
          </div>

          <div className="jobs-toolbar">
            <div className="search-box">
              <Search size={15} />
              <input className="input" placeholder="Search jobs…" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            <div className="seg">
              {[['all', 'All'], ['review', 'Needs review'], ['progress', 'In progress'], ['done', 'Completed']].map(([k, label]) => (
                <button key={k} className={filter === k ? 'active' : ''} onClick={() => setFilter(k)}>{label}</button>
              ))}
            </div>
          </div>

          <div className="card jobs-table">
            {!loaded ? (
              <div className="empty-state">
                <Spinner size={22} />
                <p style={{ marginTop: 10 }}>Loading jobs from the server…</p>
              </div>
            ) : filtered.length === 0 ? (
              <div className="empty-state">
                <div className="es-ic">{jobs.length === 0 ? <FolderOpen size={22} /> : <Search size={22} />}</div>
                <h3>{jobs.length === 0 ? 'No documentation jobs yet' : 'No jobs match'}</h3>
                <p>
                  {jobs.length === 0
                    ? 'Upload a session recording with its timestamped transcript — the agent plans the document and proposes the screenshots, you approve everything.'
                    : 'Try a different search or filter — or start a new documentation job from a session recording.'}
                </p>
                <Button variant="primary" icon={Plus} onClick={onNewJob}>New documentation job</Button>
              </div>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th style={{ width: '34%' }}>Job</th>
                    <th>Status</th>
                    <th>Source</th>
                    <th>Moments</th>
                    <th>AI cost</th>
                    <th>Owner</th>
                    <th>Updated</th>
                    <th style={{ width: 40 }} />
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((job) => {
                    const T = JOB_TYPES[job.type] || JOB_TYPES.demo
                    const Icon = TYPE_ICONS[job.type] || MonitorPlay
                    const stage = STAGE_META[job.stage] || STAGE_META.review
                    return (
                      <tr key={job.id} onClick={() => onOpenJob(job)}>
                        <td>
                          <div className="job-name-cell">
                            <span className="job-type-ic" style={{ color: T.color, background: T.bg }}><Icon size={17} strokeWidth={2} /></span>
                            <div style={{ minWidth: 0 }}>
                              <div className="jn">{job.name}</div>
                              <div className="js">{sessionTypeLabel(job.type, job.typeLabel)}</div>
                            </div>
                          </div>
                        </td>
                        <td><Badge tone={stage.tone} dot pulse={stage.pulse}>{stage.label}</Badge></td>
                        <td>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text-2)', fontWeight: 500 }}>
                            <Video size={14} style={{ color: 'var(--text-3)' }} /> {fileExt(job.source.videoName)}
                            <FileText size={14} style={{ color: 'var(--text-3)', marginLeft: 6 }} /> {job.source.vttName ? (job.source.autoTranscript && job.source.vttName === 'transcript.vtt' ? 'AUTO' : fileExt(job.source.vttName)) : 'AUTO'}
                          </span>
                        </td>
                        <td><MomentsCell job={job} project={projects[job.id]} /></td>
                        <td><CostCell project={projects[job.id]} /></td>
                        <td>
                          <div className="owner-cell"><Avatar name={profile.name} size={24} /> {profile.name}</div>
                        </td>
                        <td style={{ color: 'var(--text-3)', fontSize: 12.5 }}>{relTime(job.updatedAt)}</td>
                        <td><ChevronRight size={16} style={{ color: 'var(--text-3)' }} /></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </>
  )
}
