/**
 * Static UI metadata (the mocked agent data that used to live here was removed
 * when the UI was wired to the real Enterprise Documentation Helper backend).
 */

/* Kinds of session. The backend tells the model what each kind of
   documentation must capture (GET /session-types); "other" sends the
   user's own description instead. `example` seeds the intent placeholder. */
export const JOB_TYPES = {
  demo: { label: 'Product demo / briefing', color: '#4f46e5', bg: '#eef0fe', example: 'Document the product for partners: what it does, how it works, the architecture shown, and the follow-ups we agreed.' },
  install: { label: 'Installation & setup', color: '#0d9488', bg: '#e6f7f5', example: 'A guide the next engineer can follow to install and configure it, including the errors we hit and how we fixed them.' },
  engagement: { label: 'Customer engagement', color: '#b45309', bg: '#fdf1e2', example: 'Capture the customer’s requirements, what we proposed, their objections, and the agreed next steps with owners.' },
  training: { label: 'Training session', color: '#be185d', bg: '#fdeef4', example: 'Turn the session into course notes a new joiner can learn from, with the examples and exercises.' },
  kt: { label: 'Knowledge transfer (KT)', color: '#0369a1', bg: '#e6f3fb', example: 'Everything the new owner needs to run and support the system: architecture, repos and access, runbooks, known issues and contacts.' },
  troubleshooting: { label: 'Troubleshooting / incident', color: '#b42318', bg: '#fdecec', example: 'Record what broke, how we diagnosed it, the root cause and the fix, so the next occurrence is quick to resolve.' },
  architecture: { label: 'Architecture / design review', color: '#7c3aed', bg: '#f3edfe', example: 'Document the proposed design, the alternatives discussed, and the decisions with their reasons.' },
  meeting: { label: 'Meeting / status update', color: '#475569', bg: '#eef1f5', example: 'Summarize the decisions, action items with owners and dates, and open risks.' },
  process: { label: 'Process walkthrough', color: '#15803d', bg: '#e8f6ec', example: 'Write the process as a repeatable procedure with roles, steps, decision points and exceptions.' },
  other: { label: 'Other', color: '#64748b', bg: '#f1f4f8', example: 'Say what the document should help the reader do after reading it.' },
}

/** Display order of the session-type cards. */
export const SESSION_TYPE_ORDER = ['demo', 'install', 'engagement', 'training', 'kt', 'troubleshooting', 'architecture', 'meeting', 'process', 'other']

/** Label for a job's session type, using the user's own words for "other". */
export const sessionTypeLabel = (type, customLabel) => (
  type === 'other' ? (customLabel || 'Other session') : (JOB_TYPES[type] || JOB_TYPES.demo).label
)

export const STAGE_META = {
  analyzing: { label: 'Analyzing', tone: 'violet', pulse: true },
  review: { label: 'Needs review', tone: 'amber' },
  generating: { label: 'Generating', tone: 'violet', pulse: true },
  draft: { label: 'Draft ready', tone: 'blue' },
  exporting: { label: 'Exporting', tone: 'violet', pulse: true },
  completed: { label: 'Completed', tone: 'green' },
  failed: { label: 'Needs attention', tone: 'red' },
}

/* Copilot quick actions — sent to the backend as real revision instructions. */
export const QUICK_ACTIONS = [
  {
    key: 'actions',
    label: 'Add action items & next steps',
    instruction: 'Add an "Action Items & Next Steps" section at the end of the document, compiled from the commitments, follow-ups and open questions discussed in the session.',
  },
  {
    key: 'glossary',
    label: 'Add a glossary',
    instruction: 'Add a "Glossary" section at the end defining the key technical terms and product names this document relies on, each with a one-line meaning grounded in how the session used it.',
  },
  {
    key: 'exec',
    label: 'Tighten the executive summary',
    instruction: 'Tighten the opening/executive summary section so it reads in about 90 words while keeping every key decision, outcome and next step.',
  },
  {
    key: 'concise',
    label: 'Make it more concise',
    instruction: 'Rewrite the whole document more concisely: keep every key concept, decision, essential step, command, setting, warning and outcome, but cut background, repetition and secondary detail, and prefer short bullet points.',
  },
  {
    key: 'detailed',
    label: 'Add more detail',
    instruction: 'Expand the document with more detail from the session: explain the why as well as the how, and add the examples, exact values, caveats and answers to questions that were discussed but are missing. Do not add anything the session did not cover.',
  },
  {
    key: 'risks',
    label: 'Add risks & considerations',
    instruction: 'Add a short "Risks & Considerations" passage capturing the caveats, open risks and dependencies raised during the session, placed in the most relevant section.',
  },
]
