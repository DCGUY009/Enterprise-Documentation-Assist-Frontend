import React from 'react'
import {
  FileText, LayoutGrid, LibraryBig, BarChart3, Settings, LifeBuoy, Sparkles, ChevronRight,
} from 'lucide-react'
import { Avatar } from './ui.jsx'
import { useSettings } from '../lib/settings.js'

const NAV = [
  { key: 'jobs', label: 'Jobs', icon: LayoutGrid, section: 'workspace' },
  { key: 'templates', label: 'Templates', icon: LibraryBig, section: 'workspace' },
  { key: 'insights', label: 'Insights', icon: BarChart3, section: 'workspace' },
  { key: 'settings', label: 'Settings', icon: Settings, section: 'org' },
  { key: 'help', label: 'Help & support', icon: LifeBuoy, section: 'org' },
]

export function Shell({ activeNav = 'jobs', onNav, jobsCount, children }) {
  const { profile } = useSettings()
  const item = (n) => (
    <button key={n.key} className={`nav-item ${activeNav === n.key ? 'active' : ''}`} onClick={() => onNav?.(n.key)}>
      <n.icon size={17} strokeWidth={2} /> {n.label}
      {n.key === 'jobs' && jobsCount != null && <span className="nav-badge">{jobsCount}</span>}
    </button>
  )

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="sidebar-logo">
          <span className="logo-mark"><FileText size={17} strokeWidth={2.2} /></span>
          <span className="logo-name">DocPilot</span>
        </div>

        <nav className="nav-section">
          <div className="nav-label">Workspace</div>
          {NAV.filter((n) => n.section === 'workspace').map(item)}
        </nav>

        <nav className="nav-section">
          <div className="nav-label">Organization</div>
          {NAV.filter((n) => n.section === 'org').map(item)}
        </nav>

        <div className="sidebar-spacer" />

        <div className="sidebar-metric">
          <div className="metric-big">20.4×<span>faster</span></div>
          <div className="metric-cap">Avg. speed-up vs. writing session docs manually — human stays in the loop.</div>
        </div>

        <div className="sidebar-user">
          <Avatar name={profile.name} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="u-name" title={profile.name}>{profile.name}</div>
            <div className="u-mail" title={profile.email}>{profile.email}</div>
          </div>
        </div>
      </aside>

      <div className="main">{children}</div>
    </div>
  )
}

export function Topbar({ crumbs = [], right }) {
  return (
    <div className="topbar">
      <div className="crumb">
        {crumbs.map((c, i) => (
          <React.Fragment key={i}>
            {i > 0 && <ChevronRight size={13} className="sep" />}
            {i === crumbs.length - 1 ? (
              <span className="here">{c.label}</span>
            ) : (
              <a onClick={c.onClick}>{c.label}</a>
            )}
          </React.Fragment>
        ))}
      </div>
      <div className="topbar-right">{right}</div>
    </div>
  )
}

export const AiTag = ({ children = 'Agent' }) => (
  <span className="badge badge-violet"><Sparkles size={11} strokeWidth={2.2} /> {children}</span>
)
