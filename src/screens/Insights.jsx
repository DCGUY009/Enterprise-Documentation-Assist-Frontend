import React, { useMemo, useState } from 'react'
import { Clock3, Timer, CheckCheck, TrendingUp, FileText, FileType2, Download, BarChart3, Coins } from 'lucide-react'
import { Topbar } from '../components/shell.jsx'
import { Avatar } from '../components/ui.jsx'
import { useSettings } from '../lib/settings.js'
import { exportUrl } from '../lib/api.js'
import { relTime } from '../lib/utils.js'
import { fmtUsd, totalCost, workspaceCost } from '../lib/cost.js'

/* Single-series charts: one brand hue, marks carry color, text wears text tokens. */
const HUE = '#4f46e5'

/* Manual-authoring benchmark used for the savings estimate (per exported doc). */
const MANUAL_HOURS_PER_DOC = 4
const DOCPILOT_HOURS_PER_DOC = 0.25

/* ---------- stat tile (label · value · delta · optional sparkline) ---------- */
function Tile({ icon: Icon, label, value, note, noteGood = true, spark, color, bg }) {
  const sparkMax = spark && spark.length ? Math.max(1, ...spark) : 1
  return (
    <div className="card stat-card">
      <span className="s-label">{label}</span>
      <span className="s-value">{value}</span>
      <span className="s-note">
        {note && <b style={{ color: noteGood ? 'var(--green)' : 'var(--text-3)' }}>{note}</b>}
      </span>
      {spark && spark.length > 1 ? (
        <svg className="tile-spark" viewBox="0 0 120 30" preserveAspectRatio="none" aria-hidden>
          <polyline
            points={spark.map((v, i) => `${(i / (spark.length - 1)) * 116 + 2},${28 - (v / sparkMax) * 24}`).join(' ')}
            fill="none" stroke="#c7cbf5" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"
          />
          <circle
            cx={118} cy={28 - (spark[spark.length - 1] / sparkMax) * 24} r="3.5"
            fill={HUE} stroke="var(--surface)" strokeWidth="2"
          />
        </svg>
      ) : Icon ? (
        <span className="stat-icon" style={{ color, background: bg }}><Icon size={17} strokeWidth={2.1} /></span>
      ) : null}
    </div>
  )
}

/* ---------- line chart: docs exported per week ---------- */
function DocsLineChart({ data }) {
  const [hover, setHover] = useState(null)
  const W = 560, H = 210, PAD = { l: 30, r: 14, t: 14, b: 26 }
  const rawMax = Math.max(...data.map((d) => d.v), 0)
  const max = Math.max(4, Math.ceil(rawMax / 2) * 2)
  const step = max / 2
  const ticks = [0, step, max]
  const x = (i) => PAD.l + (i / Math.max(1, data.length - 1)) * (W - PAD.l - PAD.r)
  const y = (v) => PAD.t + (1 - v / max) * (H - PAD.t - PAD.b)
  const pts = data.map((d, i) => [x(i), y(d.v)])
  const line = pts.map((p) => p.join(',')).join(' ')
  const area = `${PAD.l},${y(0)} ${line} ${x(data.length - 1)},${y(0)}`

  const onMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const px = ((e.clientX - rect.left) / rect.width) * W
    let best = 0, bd = Infinity
    pts.forEach((p, i) => { const d = Math.abs(p[0] - px); if (d < bd) { bd = d; best = i } })
    setHover(best)
  }

  return (
    <div className="chart-wrap">
      <svg viewBox={`0 0 ${W} ${H}`} className="chart-svg" onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke="#eef0f4" strokeWidth="1" />
            <text x={PAD.l - 8} y={y(t) + 3.5} textAnchor="end" className="tick">{t}</text>
          </g>
        ))}
        {data.map((d, i) => (i % 2 === 0 ? (
          <text key={d.w} x={x(i)} y={H - 8} textAnchor="middle" className="tick">{d.w}</text>
        ) : null))}

        <polygon points={area} fill={HUE} opacity="0.1" />
        <polyline points={line} fill="none" stroke={HUE} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />

        {hover != null && (
          <line x1={pts[hover][0]} x2={pts[hover][0]} y1={PAD.t} y2={H - PAD.b} stroke="#c9cfdd" strokeWidth="1" />
        )}
        {pts.map((p, i) => (
          <circle
            key={i} cx={p[0]} cy={p[1]}
            r={hover === i ? 5 : i === pts.length - 1 ? 4.5 : 3.5}
            fill={HUE} stroke="var(--surface)" strokeWidth="2"
          />
        ))}
        <text x={pts[pts.length - 1][0] - 2} y={pts[pts.length - 1][1] - 10} textAnchor="end" className="pt-label">
          {data[data.length - 1].v}
        </text>
      </svg>
      {hover != null && (
        <div className="chart-tip" style={{ left: `${(pts[hover][0] / W) * 100}%`, top: `${(pts[hover][1] / H) * 100}%` }}>
          <b>{data[hover].v} doc{data[hover].v === 1 ? '' : 's'}</b> · week of {data[hover].w}
        </div>
      )}
    </div>
  )
}

/* ---------- horizontal bars: hours saved by document type ---------- */
function HoursBarChart({ data }) {
  const [hover, setHover] = useState(null)
  const max = Math.max(1, ...data.map((d) => d.v))
  return (
    <div className="hbar-list">
      {data.map((d, i) => (
        <div
          key={d.label} className="hbar-row"
          onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}
        >
          <span className="hbar-label">{d.label}</span>
          <div className="hbar-track">
            <div className="hbar-fill" style={{ width: `${(d.v / max) * 86}%`, opacity: hover == null || hover === i ? 1 : 0.45 }} />
            <span className="hbar-val">{d.v} h</span>
          </div>
        </div>
      ))}
    </div>
  )
}

/* ---------- data shaping ---------- */
const TEMPLATE_LABELS = {
  purpose_led: 'Purpose-led docs',
  step_by_step: 'Step-by-step guides',
  sop: 'SOPs',
  troubleshooting: 'Troubleshooting',
}

const countWords = (t) => (t ? String(t).replace(/<[^>]+>/g, ' ').trim().split(/\s+/).filter(Boolean).length : 0)

function draftWordCount(project) {
  const sections = project.draft?.sections
  if (!Array.isArray(sections)) return 0
  return sections.reduce((a, s) => a + countWords(s.heading) + countWords(s.content), 0)
}

function fmtHours(h) {
  if (h <= 0) return '0 h'
  if (h < 1) return `${Math.round(h * 60)} min`
  return `${Math.round(h * 10) / 10} h`
}

function fmtMinutes(ms) {
  const min = Math.round(ms / 60000)
  if (min < 60) return `${min} min`
  return `${Math.floor(min / 60)} h ${min % 60} m`
}

/* ---------- screen ---------- */
export function InsightsScreen({ projects, loaded }) {
  const { profile } = useSettings()
  const list = useMemo(() => Object.values(projects), [projects])
  const completed = useMemo(
    () => list
      .filter((p) => p.status === 'complete')
      .map((p) => ({ ...p, updatedMs: Date.parse(p.updated_at || '') || 0, createdMs: Date.parse(p.created_at || '') || 0 }))
      .sort((a, b) => b.updatedMs - a.updatedMs),
    [list],
  )

  const weekly = useMemo(() => {
    const weeks = []
    const now = new Date()
    const day = now.getDay()
    const thisWeekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - day)
    for (let i = 7; i >= 0; i--) {
      const start = new Date(thisWeekStart.getTime() - i * 7 * 24 * 3600 * 1000)
      const end = new Date(start.getTime() + 7 * 24 * 3600 * 1000)
      weeks.push({
        w: start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        v: completed.filter((p) => p.updatedMs >= start.getTime() && p.updatedMs < end.getTime()).length,
      })
    }
    return weeks
  }, [completed])

  const acceptance = useMemo(() => {
    let accepted = 0
    let decided = 0
    for (const p of list) {
      for (const c of p.candidates || []) {
        if (c.status === 'approved' || c.status === 'approved_with_changes') { accepted += 1; decided += 1 }
        else if (c.status === 'removed') decided += 1
      }
    }
    return decided ? Math.round((accepted / decided) * 100) : null
  }, [list])

  const turnaround = useMemo(() => {
    const durations = completed
      .map((p) => p.updatedMs - p.createdMs)
      .filter((d) => d > 0)
      .sort((a, b) => a - b)
    if (!durations.length) return null
    return durations[Math.floor(durations.length / 2)]
  }, [completed])

  const byType = useMemo(() => {
    const groups = {}
    for (const p of completed) {
      const label = TEMPLATE_LABELS[p.template] || 'Other'
      groups[label] = (groups[label] || 0) + 1
    }
    return Object.entries(groups)
      .map(([label, n]) => ({ label, v: Math.round(n * (MANUAL_HOURS_PER_DOC - DOCPILOT_HOURS_PER_DOC) * 10) / 10 }))
      .sort((a, b) => b.v - a.v)
  }, [completed])

  const spend = useMemo(() => workspaceCost(list), [list])
  const hoursSaved = completed.length * (MANUAL_HOURS_PER_DOC - DOCPILOT_HOURS_PER_DOC)
  const thisWeek = weekly[weekly.length - 1]?.v || 0
  const recent = completed.slice(0, 6)

  return (
    <>
      <Topbar crumbs={[{ label: 'Workspace' }, { label: 'Insights' }]} />
      <div className="content">
        <div className="content-pad">
          <div className="page-head">
            <div>
              <div className="page-title">Insights</div>
              <div className="page-sub">What the workspace is getting back from documenting with an agent in the loop — computed from your real jobs.</div>
            </div>
          </div>

          <div className="stats-row">
            <Tile label="Docs exported" value={String(completed.length)} note={thisWeek ? `+${thisWeek} this week` : loaded ? 'export a draft to grow this' : '…'} noteGood={!!thisWeek} spark={weekly.map((w) => w.v)} />
            <Tile icon={Clock3} label="Hours saved" value={fmtHours(hoursSaved)} note="vs. manual (estimate)" noteGood={hoursSaved > 0} color="#4f46e5" bg="var(--primary-tint)" />
            <Tile icon={Timer} label="Median job → export" value={turnaround ? fmtMinutes(turnaround) : '—'} note={turnaround ? 'upload to finished files' : 'no exports yet'} noteGood={false} color="#b45309" bg="var(--amber-bg)" />
            <Tile icon={CheckCheck} label="Moment acceptance" value={acceptance == null ? '—' : `${acceptance}%`} note={acceptance == null ? 'no reviews yet' : 'of AI-proposed screenshots kept'} noteGood={acceptance != null && acceptance >= 50} color="#15903f" bg="var(--green-tint)" />
          </div>

          <div className="insights-grid">
            <div className="card chart-card">
              <div className="chart-head">
                <div>
                  <div className="ch-title">Documents exported per week</div>
                  <div className="ch-sub">Last 8 weeks · all document types</div>
                </div>
                {thisWeek > 0 && <span className="badge badge-green"><TrendingUp size={11} /> active</span>}
              </div>
              <DocsLineChart data={weekly} />
            </div>

            <div className="card chart-card">
              <div className="chart-head">
                <div>
                  <div className="ch-title">Hours saved by document type</div>
                  <div className="ch-sub">vs. writing the same docs manually</div>
                </div>
              </div>
              {byType.length ? <HoursBarChart data={byType} /> : (
                <div style={{ padding: '34px 10px', textAlign: 'center', color: 'var(--text-3)', fontSize: 12.5 }}>
                  <BarChart3 size={20} style={{ marginBottom: 8 }} />
                  <div>Nothing exported yet — finished jobs appear here by template.</div>
                </div>
              )}
              <div className="chart-foot-note">Estimate: manual authoring benchmarked at ~{MANUAL_HOURS_PER_DOC} h per session; the reviewed AI workflow at ~{Math.round(DOCPILOT_HOURS_PER_DOC * 60)} min including review.</div>
            </div>
          </div>

          <div className="card cost-card" style={{ marginTop: 16 }}>
            <div className="chart-head">
              <div>
                <div className="ch-title"><Coins size={14} style={{ verticalAlign: -2, marginRight: 6 }} />AI cost</div>
                <div className="ch-sub">
                  {spend.jobs
                    ? `Measured on ${spend.jobs} job${spend.jobs === 1 ? '' : 's'} from the token usage each model call reported`
                    : 'Recorded for every job planned from now on'}
                </div>
              </div>
            </div>
            <div className="cost-kpis">
              <div><span>Total spend</span><b>{spend.jobs ? fmtUsd(spend.total) : '—'}</b></div>
              <div><span>Avg. first draft</span><b>{spend.avgFirstDraft == null ? '—' : fmtUsd(spend.avgFirstDraft)}</b><em>plan + writing</em></div>
              <div><span>Changes after drafting</span><b>{spend.jobs ? fmtUsd(spend.changesTotal) : '—'}</b><em>{spend.revisions} copilot revision{spend.revisions === 1 ? '' : 's'}</em></div>
              <div><span>Avg. per revision</span><b>{spend.avgPerRevision == null ? '—' : fmtUsd(spend.avgPerRevision)}</b></div>
            </div>
          </div>

          <div className="card jobs-table" style={{ marginTop: 16 }}>
            <div className="table-head-row">
              <span className="ch-title" style={{ fontSize: 13.5 }}>Recent exports</span>
            </div>
            <table>
              <thead>
                <tr><th>Document</th><th>Formats</th><th>Words</th><th>AI cost</th><th>Owner</th><th>Exported</th></tr>
              </thead>
              <tbody>
                {recent.length === 0 && (
                  <tr style={{ cursor: 'default' }}>
                    <td colSpan={6} style={{ textAlign: 'center', color: 'var(--text-3)', padding: '26px 0' }}>
                      No exports yet — complete a job and its DOCX/PDF land here.
                    </td>
                  </tr>
                )}
                {recent.map((p) => {
                  const words = draftWordCount(p)
                  return (
                    <tr key={p.id} style={{ cursor: 'default' }}>
                      <td style={{ fontWeight: 600 }}>{p.draft?.title || p.title || p.name}</td>
                      <td>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 12 }}>
                          {p.docx_ready && (
                            <a href={exportUrl(p.id, 'docx')} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: 'var(--blue)', fontWeight: 600, textDecoration: 'none' }}>
                              <FileText size={14} /> Word <Download size={11} />
                            </a>
                          )}
                          {p.pdf_ready && (
                            <a href={exportUrl(p.id, 'pdf')} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: 'var(--red)', fontWeight: 600, textDecoration: 'none' }}>
                              <FileType2 size={14} /> PDF <Download size={11} />
                            </a>
                          )}
                        </span>
                      </td>
                      <td style={{ color: 'var(--text-2)' }}>{words ? words.toLocaleString() : '—'}</td>
                      <td style={{ color: 'var(--text-2)', fontVariantNumeric: 'tabular-nums' }}>{totalCost(p) == null ? '—' : fmtUsd(totalCost(p))}</td>
                      <td><span className="owner-cell"><Avatar name={profile.name} size={24} /> {profile.name}</span></td>
                      <td style={{ color: 'var(--text-3)', fontSize: 12.5 }}>{relTime(p.updatedMs)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  )
}
