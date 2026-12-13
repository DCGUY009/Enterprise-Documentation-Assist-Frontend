import React, { useEffect, useState } from 'react'
import { BookA } from 'lucide-react'
import { Button, Field, Modal, useToast } from './ui.jsx'
import { fetchEstimate, fetchSystem, updateProject } from '../lib/api.js'

let systemCache = null
/** Server capabilities (GET /system), fetched once per page load. */
export function useSystem() {
  const [system, setSystem] = useState(systemCache)
  useEffect(() => {
    if (systemCache) return undefined
    let alive = true
    fetchSystem().then((s) => { systemCache = s; if (alive) setSystem(s) }).catch(() => {})
    return () => { alive = false }
  }, [])
  return system
}

export const GLOSSARY_PLACEHOLDER = [
  'CipherTrust Manager',
  'N8 N, N 8 N -> n8n',
  'CRDP => CipherTrust RESTful Data Protection (CRDP)',
].join('\n')

export function GlossaryHelp() {
  return (
    <div className="glossary-help">
      One term per line. Write <code>heard as -&gt; correct</code> to fix how the transcript spells it
      (several variants separated by commas). Plain lines tell the AI the exact spelling to use.
    </div>
  )
}

/** Count usable glossary lines (comments and blanks excluded). */
export function glossaryTermCount(text) {
  return (text || '').split('\n').filter((l) => l.trim() && !l.trim().startsWith('#')).length
}

/** Edit a job's glossary; it applies to every AI step from now on. */
export function GlossaryModal({ project, onClose, onSaved }) {
  const toast = useToast()
  const [text, setText] = useState(project.glossary || '')
  const [saving, setSaving] = useState(false)
  const save = async () => {
    setSaving(true)
    try {
      const updated = await updateProject(project.id, { glossary: text })
      onSaved(updated)
      toast('Glossary saved — the next AI step uses these spellings.', 'success')
      onClose()
    } catch (e) {
      toast(`Could not save the glossary: ${e.message}`, 'warn')
    } finally {
      setSaving(false)
    }
  }
  return (
    <Modal
      title="Job glossary"
      sub="Names the transcript gets wrong — products, acronyms, people. Corrections are applied to the transcript before the AI reads it."
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon={BookA} disabled={saving} onClick={save}>Save glossary</Button>
        </>
      }
    >
      <Field label="Terms">
        <textarea
          className="textarea mono-textarea"
          style={{ minHeight: 170 }}
          placeholder={GLOSSARY_PLACEHOLDER}
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={8000}
        />
      </Field>
      <GlossaryHelp />
    </Modal>
  )
}

/**
 * Server cost estimate for a job ({steps, first_draft_usd, per_revision_usd,
 * budget_usd, spent_usd, remaining_usd, basis}); refreshed when the job changes.
 */
export function useEstimate(project) {
  const [estimate, setEstimate] = useState(null)
  const key = `${project?.id}|${project?.updated_at}|${project?.status}`
  useEffect(() => {
    if (!project?.id) return undefined
    let alive = true
    fetchEstimate(project.id).then((e) => alive && setEstimate(e)).catch(() => {})
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return estimate
}
