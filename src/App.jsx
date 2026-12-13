import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { ToastProvider, useToast } from './components/ui.jsx'
import { Shell } from './components/shell.jsx'
import { JobsScreen } from './screens/Jobs.jsx'
import { NewJobScreen, AnalyzingScreen } from './screens/NewJob.jsx'
import { ReviewScreen } from './screens/Review.jsx'
import { EditorScreen } from './screens/Editor.jsx'
import { TemplatesScreen } from './screens/Templates.jsx'
import { InsightsScreen } from './screens/Insights.jsx'
import { SettingsScreen, HelpScreen } from './screens/Settings.jsx'
import {
  BUSY_STATUSES,
  analyzeProject,
  apiAsset,
  fetchProject,
  fetchProjects,
  mergedFromPlanEvidence,
  projectToJob,
} from './lib/api.js'
import {
  TEMPLATE_TO_TYPE,
  loadBuiltInTemplates,
  loadCustomTemplates,
  persistCustomTemplates,
} from './data/templates.js'
import { parseVtt, mergeCues } from './lib/vtt.js'

/* Jobs created before the server stored session_type kept it in this browser;
   read it as a fallback, then fall back to the template mapping. */
const JOB_TYPES_KEY = 'docpilot.jobTypes.v1'
const readTypeOverrides = () => {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(JOB_TYPES_KEY) ?? '{}')
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function AppInner() {
  const toast = useToast()
  const [projects, setProjects] = useState({}) // id -> backend ProjectResponse
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState(null)
  const [templates, setTemplates] = useState(loadCustomTemplates)
  const [typeOverrides] = useState(readTypeOverrides)
  const [clientData, setClientData] = useState({}) // id -> {merged, cueCount, chat}
  const [screen, setScreen] = useState({ name: 'jobs' })

  /* ---------- server state ---------- */
  const acceptProject = useCallback((project) => {
    if (!project?.id) return
    setProjects((all) => ({ ...all, [project.id]: project }))
  }, [])

  const reloadProjects = useCallback(async () => {
    const list = await fetchProjects()
    setProjects(Object.fromEntries(list.map((p) => [p.id, p])))
  }, [])

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const [list, builtIns] = await Promise.all([fetchProjects(), loadBuiltInTemplates()])
        if (!alive) return
        setProjects(Object.fromEntries(list.map((p) => [p.id, p])))
        setTemplates((custom) => [...builtIns, ...custom.filter((t) => !t.builtIn)])
        setLoadError(null)
      } catch (e) {
        if (alive) setLoadError(e.message || 'Could not reach the backend.')
      } finally {
        if (alive) setLoaded(true)
      }
    })()
    return () => { alive = false }
  }, [])

  /* poll the open job while the backend is working on it */
  const openId = screen.jobId || null
  const openStatus = openId ? projects[openId]?.status : null
  useEffect(() => {
    if (!openId || !BUSY_STATUSES.has(openStatus)) return
    const timer = window.setInterval(async () => {
      try { acceptProject(await fetchProject(openId)) } catch { /* transient */ }
    }, 1800)
    return () => window.clearInterval(timer)
  }, [openId, openStatus, acceptProject])

  /* keep the dashboard fresh while any job is processing in the background */
  const anyBusy = useMemo(
    () => Object.values(projects).some((p) => BUSY_STATUSES.has(p.status)),
    [projects],
  )
  useEffect(() => {
    if (screen.name !== 'jobs' || !anyBusy) return
    const timer = window.setInterval(() => { reloadProjects().catch(() => {}) }, 4000)
    return () => window.clearInterval(timer)
  }, [screen.name, anyBusy, reloadProjects])

  /* ---------- derived views ---------- */
  const templateNames = useMemo(
    () => Object.fromEntries(templates.map((t) => [t.id, t.name])),
    [templates],
  )

  const typeOf = useCallback(
    (project) => typeOverrides[project.id] || TEMPLATE_TO_TYPE[project.template] || 'demo',
    [typeOverrides],
  )

  const jobs = useMemo(
    () => Object.values(projects)
      .map((p) => projectToJob(p, { templateNames, typeOf }))
      .sort((a, b) => b.updatedAt - a.updatedAt),
    [projects, templateNames, typeOf],
  )

  /* built-in template usage counted from real jobs */
  const templatesWithUsage = useMemo(() => templates.map((t) => (
    t.builtIn
      ? { ...t, usedCount: Object.values(projects).filter((p) => p.template === t.id).length }
      : t
  )), [templates, projects])

  const currentProject = openId ? projects[openId] || null : null
  const currentJob = useMemo(
    () => (currentProject ? projectToJob(currentProject, { templateNames, typeOf }) : null),
    [currentProject, templateNames, typeOf],
  )

  /* ---------- per-job client-only data (transcript cache, copilot chat) ---------- */
  const patchClient = useCallback((id) => (patch) => {
    setClientData((all) => {
      const prev = all[id] || {}
      const p = typeof patch === 'function' ? patch(prev) : patch
      return { ...all, [id]: { ...prev, ...p } }
    })
  }, [])

  useEffect(() => {
    if (!openId || !['review', 'editor'].includes(screen.name)) return
    const project = projects[openId]
    if (!project || clientData[openId]?.merged) return
    let alive = true
    ;(async () => {
      let merged = []
      let cueCount = 0
      try {
        const url = apiAsset(project.transcript_url)
        if (url) {
          const raw = await (await fetch(url)).text()
          const cues = parseVtt(raw)
          cueCount = cues.length
          merged = mergeCues(cues)
        }
      } catch { /* fall through to plan evidence */ }
      if (!merged.length) merged = mergedFromPlanEvidence(project)
      if (alive) patchClient(openId)({ merged, cueCount })
    })()
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId, screen.name, projects[openId]?.transcript_url])

  /* templates: create or update (built-ins never change; customs persist locally) */
  const saveTemplate = useCallback((tpl) => {
    setTemplates((ts) => {
      const i = ts.findIndex((t) => t.id === tpl.id)
      const next = i === -1 ? [...ts, tpl] : ts.map((t, j) => (j === i ? tpl : t))
      persistCustomTemplates(next)
      return next
    })
  }, [])

  /* ---------- navigation ---------- */
  const goJobs = () => setScreen({ name: 'jobs' })
  const navTo = (name) => setScreen({ name })

  const openJob = async (job) => {
    const project = projects[job.id]
    if (job.stage === 'analyzing' || job.stage === 'failed') {
      setScreen({ name: 'analyzing', jobId: job.id })
      // A job stuck in "uploaded" never had its analysis kicked off — self-heal.
      if (project?.status === 'uploaded') {
        try { acceptProject(await analyzeProject(job.id)) } catch (e) { toast(e.message, 'warn') }
      }
    } else if (job.stage === 'review') {
      setScreen({ name: 'review', jobId: job.id })
    } else {
      setScreen({ name: 'editor', jobId: job.id })
    }
  }

  /** Called by the wizard once the upload finished and the project exists. */
  const startAnalysis = async ({ project }) => {
    acceptProject(project)
    setScreen({ name: 'analyzing', jobId: project.id })
    try {
      acceptProject(await analyzeProject(project.id))
    } catch (e) {
      toast(`Could not start the analysis: ${e.message}`, 'warn')
    }
  }

  const retryAnalysis = async (job) => {
    try {
      acceptProject(await analyzeProject(job.id))
      toast('Analysis restarted.', 'info')
    } catch (e) {
      toast(e.message, 'warn')
    }
  }

  const activeNav = ['templates', 'insights', 'settings', 'help'].includes(screen.name) ? screen.name : 'jobs'
  const openData = openId ? (clientData[openId] || {}) : {}

  return (
    <Shell activeNav={activeNav} onNav={navTo} jobsCount={jobs.length}>
      {screen.name === 'jobs' && (
        <JobsScreen
          jobs={jobs}
          projects={projects}
          loaded={loaded}
          loadError={loadError}
          onRetryLoad={() => { setLoadError(null); reloadProjects().catch((e) => setLoadError(e.message)) }}
          onNewJob={() => setScreen({ name: 'new' })}
          onOpenJob={openJob}
        />
      )}

      {screen.name === 'new' && (
        <NewJobScreen
          templates={templatesWithUsage}
          initialTemplateId={screen.templateId}
          onCreateTemplate={saveTemplate}
          onCancel={goJobs}
          onStarted={startAnalysis}
        />
      )}

      {screen.name === 'analyzing' && currentJob && currentProject && (
        <AnalyzingScreen
          job={currentJob}
          project={currentProject}
          onDone={() => setScreen({ name: 'review', jobId: currentJob.id })}
          onEditorReady={() => setScreen({ name: 'editor', jobId: currentJob.id })}
          onRetry={() => retryAnalysis(currentJob)}
          onCancel={goJobs}
        />
      )}

      {screen.name === 'review' && currentJob && currentProject && (
        <ReviewScreen
          job={currentJob}
          project={currentProject}
          merged={openData.merged || []}
          onAccept={acceptProject}
          onBack={goJobs}
          onGenerated={() => setScreen({ name: 'editor', jobId: currentJob.id })}
        />
      )}

      {screen.name === 'editor' && currentJob && currentProject && (
        <EditorScreen
          key={currentJob.id}
          job={currentJob}
          project={currentProject}
          merged={openData.merged || []}
          chat={openData.chat || []}
          setChat={(updater) => patchClient(currentJob.id)((prev) => ({
            chat: typeof updater === 'function' ? updater(prev.chat || []) : updater,
          }))}
          onAccept={acceptProject}
          onBack={goJobs}
          onRevisit={() => setScreen({ name: 'review', jobId: currentJob.id })}
        />
      )}

      {screen.name === 'templates' && (
        <TemplatesScreen
          templates={templatesWithUsage}
          onSaveTemplate={saveTemplate}
          onUseTemplate={(tpl) => setScreen({ name: 'new', templateId: tpl.id })}
        />
      )}

      {screen.name === 'insights' && <InsightsScreen projects={projects} loaded={loaded} />}
      {screen.name === 'settings' && <SettingsScreen templates={templatesWithUsage} />}
      {screen.name === 'help' && <HelpScreen onNewJob={() => setScreen({ name: 'new' })} />}
    </Shell>
  )
}

export default function App() {
  return (
    <ToastProvider>
      <AppInner />
    </ToastProvider>
  )
}
