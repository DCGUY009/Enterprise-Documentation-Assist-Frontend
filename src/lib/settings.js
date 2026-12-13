/**
 * Local workspace settings — a tiny reactive store persisted in this browser.
 *
 * The backend is a single-user service with no accounts, so the profile and
 * new-job defaults live client-side. Everything here is *used*: the profile
 * feeds the sidebar, job owner column and template author; the defaults
 * pre-fill the new-job wizard.
 */
import { useEffect, useState } from 'react'

const KEY = 'docpilot.settings.v1'

const DEFAULTS = {
  profile: { name: 'You', email: '' },
  workspaceName: 'My workspace',
  defaults: {
    sessionType: 'demo',
    detailLevel: 'standard', // concise | standard | detailed
    templateId: null, // null = follow the session type's suggested template
    glossary: '', // workspace glossary pre-filled into every new job
    budgetUsd: null, // default per-job AI budget (null = no cap)
    visionTriage: false, // run the AI screenshot check on new jobs
  },
}

function load() {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(KEY) ?? 'null')
    if (!parsed || typeof parsed !== 'object') return structuredClone(DEFAULTS)
    return {
      ...DEFAULTS,
      ...parsed,
      profile: { ...DEFAULTS.profile, ...(parsed.profile || {}) },
      defaults: { ...DEFAULTS.defaults, ...(parsed.defaults || {}) },
    }
  } catch {
    return structuredClone(DEFAULTS)
  }
}

let state = load()
const subscribers = new Set()

export const getSettings = () => state

export function updateSettings(patch) {
  state = {
    ...state,
    ...patch,
    profile: { ...state.profile, ...(patch.profile || {}) },
    defaults: { ...state.defaults, ...(patch.defaults || {}) },
  }
  try { window.localStorage.setItem(KEY, JSON.stringify(state)) } catch { /* private mode */ }
  for (const notify of subscribers) notify(state)
}

/** React hook — re-renders the component whenever settings change anywhere. */
export function useSettings() {
  const [snapshot, setSnapshot] = useState(state)
  useEffect(() => {
    subscribers.add(setSnapshot)
    return () => subscribers.delete(setSnapshot)
  }, [])
  return snapshot
}
