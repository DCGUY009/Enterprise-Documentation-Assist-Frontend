import { uid } from '../lib/utils.js'
import { fetchTemplates } from '../lib/api.js'

/**
 * Templates.
 *
 * Built-in templates come from the backend (`GET /templates`) — they are the
 * document types the planning model understands natively. The backend plans the
 * section structure from your purpose, so built-ins carry no fixed skeleton.
 *
 * Custom templates are stored locally (this browser) and are applied by
 * folding their section skeleton and writing options into the job's
 * additional instructions for the planning/authoring model.
 */

const CUSTOM_TEMPLATES_KEY = 'docpilot.templates.v1'

/** Descriptions for the backend built-ins (the API only carries label + summary). */
const BUILT_IN_DETAILS = {
  purpose_led: {
    kind: 'demo',
    description: 'The default: the AI organizes the document entirely around your stated purpose and audience — best when the session doesn\'t fit a rigid format.',
  },
  step_by_step: {
    kind: 'install',
    description: 'A procedure the next person can repeat — ordered steps grounded in what was actually done in the recording.',
  },
  sop: {
    kind: 'engagement',
    description: 'A standard operating procedure capturing the operational sequence shown in the session, written for repeatable execution.',
  },
  troubleshooting: {
    kind: 'rca',
    description: 'The diagnostic-and-resolution flow: symptoms, what was tried, what worked, and guidance for the next occurrence.',
  },
}

/** Session type -> suggested backend template. */
export const TYPE_TO_TEMPLATE = {
  demo: 'purpose_led',
  install: 'step_by_step',
  engagement: 'sop',
  training: 'purpose_led',
  kt: 'purpose_led',
  troubleshooting: 'troubleshooting',
  architecture: 'purpose_led',
  meeting: 'purpose_led',
  process: 'sop',
  other: 'purpose_led',
}

/** Backend template -> session type used for icons/grouping. */
export const TEMPLATE_TO_TYPE = {
  purpose_led: 'demo',
  step_by_step: 'install',
  sop: 'engagement',
  troubleshooting: 'troubleshooting',
}

export const TONE_OPTIONS = ['Formal', 'Technical', 'Conversational']
export const DETAIL_OPTIONS = ['Concise', 'Standard', 'Detailed']

/** Job-level depth of the documentation (sent to the backend as detail_level). */
export const DETAIL_LEVELS = {
  concise: {
    label: 'Concise',
    summary: 'Only the important things: key concepts, decisions, essential steps and warnings. Short sections, fewer screenshots.',
  },
  standard: {
    label: 'Standard',
    summary: 'Every main topic with enough explanation to understand and act on it.',
  },
  detailed: {
    label: 'Detailed',
    summary: 'Comprehensive: every step, setting, example, caveat and answered question, with a screenshot for each distinct screen.',
  },
}

/** A custom template's "detail" option as a job detail level (null if unset). */
export const templateDetailLevel = (tpl) => (
  { Concise: 'concise', Standard: 'standard', Detailed: 'detailed' }[tpl?.detail] || null
)
export const FIGURE_OPTIONS = ['Minimal', 'Key moments', 'Every step']

/** Load the backend's built-in templates, mapped into UI template objects. */
export async function loadBuiltInTemplates() {
  const served = await fetchTemplates()
  return Object.entries(served).map(([id, t]) => ({
    id,
    name: t.label,
    kind: BUILT_IN_DETAILS[id]?.kind || 'custom',
    builtIn: true,
    description: BUILT_IN_DETAILS[id]?.description || t.summary,
    sections: [], // the AI plans sections from your purpose — no fixed skeleton
    tone: 'Formal',
    detail: 'Standard',
    figures: 'Key moments',
    usedCount: 0, // filled in from real project usage
    author: 'Built-in',
    updatedAt: null,
  }))
}

export function loadCustomTemplates() {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(CUSTOM_TEMPLATES_KEY) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter((t) => t && t.id && t.name) : []
  } catch {
    return []
  }
}

export function persistCustomTemplates(templates) {
  window.localStorage.setItem(
    CUSTOM_TEMPLATES_KEY,
    JSON.stringify(templates.filter((t) => !t.builtIn)),
  )
}

/**
 * How a template translates into a backend job:
 * built-ins map 1:1 onto the backend template key; custom templates ride on
 * `purpose_led` with their skeleton folded into additional instructions.
 */
export function templateJobFields(tpl) {
  if (!tpl) return { template: 'purpose_led', additionalInstructions: '' }
  if (tpl.builtIn) return { template: tpl.id, additionalInstructions: '' }
  const parts = []
  if (tpl.sections?.length) {
    parts.push(`Structure the document with these sections in order: ${tpl.sections.join('; ')}. Drop a section only if the session contains nothing for it.`)
  }
  if (tpl.tone) parts.push(`Write in a ${tpl.tone.toLowerCase()} tone.`)
  // The template's detail option becomes the job's level of detail instead
  // (see templateDetailLevel), so it is not repeated as free text here.
  if (tpl.figures) parts.push(`Screenshot density: ${tpl.figures.toLowerCase()}.`)
  return { template: 'purpose_led', additionalInstructions: parts.join(' ') }
}

export function blankTemplate() {
  return {
    id: uid('tpl'),
    name: '',
    kind: 'custom',
    builtIn: false,
    description: '',
    sections: ['Overview', 'Details', 'Next Steps'],
    tone: 'Formal', detail: 'Standard', figures: 'Key moments',
    usedCount: 0, author: null, updatedAt: Date.now(),
  }
}
