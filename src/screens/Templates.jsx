import React, { useState } from 'react'
import { Plus, LibraryBig } from 'lucide-react'
import { Topbar } from '../components/shell.jsx'
import { Button, useToast } from '../components/ui.jsx'
import { TemplateCard, TemplatePreviewModal, TemplateEditorModal } from '../components/TemplateBits.jsx'
import { uid } from '../lib/utils.js'

export function TemplatesScreen({ templates, onSaveTemplate, onUseTemplate }) {
  const toast = useToast()
  const [preview, setPreview] = useState(null) // template
  const [editing, setEditing] = useState(null) // {initial} | 'new'

  const save = (tpl) => {
    onSaveTemplate(tpl)
    setEditing(null)
    setPreview(null)
    toast(`Template "${tpl.name}" saved — it's now available on every new job.`, 'success')
  }

  const duplicate = (tpl) => {
    setEditing({
      ...tpl,
      id: uid('tpl'),
      name: `${tpl.name} (copy)`,
      builtIn: false,
      usedCount: 0,
      // Section-less built-ins are AI-planned; a custom copy needs a concrete skeleton.
      sections: tpl.sections.length ? [...tpl.sections] : ['Overview', 'Details', 'Next Steps'],
    })
  }

  const builtIn = templates.filter((t) => t.builtIn)
  const custom = templates.filter((t) => !t.builtIn)

  return (
    <>
      <Topbar
        crumbs={[{ label: 'Workspace' }, { label: 'Templates' }]}
        right={<Button variant="primary" icon={Plus} onClick={() => setEditing('new')}>New template</Button>}
      />
      <div className="content">
        <div className="content-pad">
          <div className="page-head">
            <div>
              <div className="page-title">Templates</div>
              <div className="page-sub">The skeleton your documentation is written into. Pick one when creating a job — or make your own, right from the job wizard.</div>
            </div>
          </div>

          {custom.length > 0 && (
            <>
              <div className="tpl-group-label">Your templates</div>
              <div className="tpl-grid">
                {custom.map((t) => (
                  <TemplateCard
                    key={t.id} tpl={t}
                    onPreview={() => setPreview(t)}
                    onEdit={() => setEditing(t)}
                    onDuplicate={() => duplicate(t)}
                  />
                ))}
              </div>
            </>
          )}

          <div className="tpl-group-label">Built-in templates</div>
          <div className="tpl-grid">
            {builtIn.map((t) => (
              <TemplateCard
                key={t.id} tpl={t}
                onPreview={() => setPreview(t)}
                onDuplicate={() => duplicate(t)}
              />
            ))}
            <button className="tpl-new-card" onClick={() => setEditing('new')}>
              <span className="tpl-ic" style={{ width: 38, height: 38, color: 'var(--violet)', background: 'var(--violet-tint)' }}><LibraryBig size={18} /></span>
              <span style={{ fontWeight: 600 }}>Create a template</span>
              <span style={{ fontSize: 12, color: 'var(--text-3)' }}>Start from scratch, or duplicate a built-in and tweak it.</span>
            </button>
          </div>
        </div>
      </div>

      {preview && (
        <TemplatePreviewModal
          tpl={preview}
          onClose={() => setPreview(null)}
          onUse={() => { setPreview(null); onUseTemplate(preview) }}
          onEdit={!preview.builtIn ? () => { setEditing(preview); setPreview(null) } : undefined}
        />
      )}
      {editing && (
        <TemplateEditorModal
          initial={editing === 'new' ? null : editing}
          onSave={save}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  )
}
