import React, { useState } from 'react'
import { AlertTriangle, Coins, Wallet } from 'lucide-react'
import { Button, Progress, useToast } from './ui.jsx'
import { updateProject } from '../lib/api.js'
import { costGroups, costOf, fmtTokens, fmtUsd, hasUnpriced } from '../lib/cost.js'
import { relTime } from '../lib/utils.js'

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

/** Budget status + editor, with what the next AI steps are expected to cost. */
function BudgetCard({ project, estimate, onAccept }) {
  const toast = useToast()
  const budget = project.budget_usd
  const spent = costOf(project)?.total.cost_usd || 0
  const [value, setValue] = useState(budget ? String(budget) : '')
  const [saving, setSaving] = useState(false)
  const save = async (next) => {
    setSaving(true)
    try {
      const updated = await updateProject(project.id, { budget_usd: next })
      onAccept(updated)
      setValue(next ? String(next) : '')
      toast(next ? `Budget set to ${fmtUsd(next)}.` : 'Budget removed: no limit for this job.', 'success')
    } catch (e) {
      toast(`Could not update the budget: ${e.message}`, 'warn')
    } finally {
      setSaving(false)
    }
  }
  const parsed = Number.parseFloat(value)
  const pct = budget ? Math.min(100, (spent / budget) * 100) : 0
  const nextChange = estimate?.per_revision_usd
  return (
    <div className="budget-card">
      <div className="bc-head">
        <Wallet size={14} /> <b>Budget</b>
        <span className="bc-status">
          {budget ? `${fmtUsd(spent)} of ${fmtUsd(budget)} used` : 'No limit set'}
        </span>
      </div>
      {budget ? <Progress value={pct} tone={pct >= 90 ? 'red' : pct >= 70 ? 'amber' : 'green'} /> : null}
      <div className="bc-edit">
        <span className="ao-prefix">$</span>
        <input
          className="input" inputMode="decimal" placeholder="no limit" value={value}
          onChange={(e) => setValue(e.target.value.replace(/[^0-9.]/g, ''))}
        />
        <Button size="sm" variant="secondary" disabled={saving || !(parsed > 0) || parsed === budget} onClick={() => save(parsed)}>
          {budget ? 'Update' : 'Set budget'}
        </Button>
        {budget ? <Button size="sm" variant="ghost" disabled={saving} onClick={() => save(0)}>Remove</Button> : null}
      </div>
      {nextChange != null && (
        <div className="bc-note">
          Next copilot change ≈ {fmtUsd(nextChange)}
          {budget && nextChange > 0 ? ` · room for about ${Math.max(0, Math.floor((budget - spent) / nextChange))} more` : ''}
          {estimate?.basis ? ` · ${estimate.basis}` : ''}
        </div>
      )}
    </div>
  )
}

function CostRow({ entry }) {
  const failed = entry.succeeded === false
  return (
    <div className={`cost-row ${failed ? 'failed' : ''}`}>
      <div className="cr-main">
        <div className="cr-label">
          {entry.label}
          {entry.instruction ? <span className="cr-instr"> — “{entry.instruction}”</span> : null}
        </div>
        <div className="cr-meta">
          {entry.provider === 'mock' ? 'mock provider' : entry.model}
          {' · '}{fmtTokens(entry.input_tokens)} in
          {entry.cached_input_tokens ? ` (${fmtTokens(entry.cached_input_tokens)} cached)` : ''}
          {' · '}{fmtTokens(entry.output_tokens)} out
          {entry.at ? ` · ${relTime(Date.parse(entry.at))}` : ''}
          {failed && <> · <b>failed, still billed</b></>}
        </div>
      </div>
      <div className="cr-cost">{entry.cost_usd == null ? 'no rate' : fmtUsd(entry.cost_usd)}</div>
    </div>
  )
}

/** First-draft vs. ongoing-change cost for one job, from the server ledger. */
export function CostPanel({ project, estimate, onAccept }) {
  const cost = costOf(project)
  if (!cost) {
    return (
      <div className="cost-scroll">
        {onAccept && <BudgetCard project={project} estimate={estimate} onAccept={onAccept} />}
        <div className="cost-empty">
          <Coins size={20} />
          <div>
            Cost wasn't recorded for this job because it ran before cost tracking was added.
            Planning, drafting and copilot changes from now on are tracked here.
          </div>
        </div>
      </div>
    )
  }
  const { firstDraft, changes } = costGroups(project)
  const drafted = firstDraft.some((e) => e.stage === 'authoring' && e.succeeded !== false)
  const allMock = cost.entries.every((e) => e.provider === 'mock')

  return (
    <div className="cost-scroll">
      <div className="cost-summary">
        <div className="cs-total">
          <span>Total AI cost</span>
          <b>{fmtUsd(cost.total.cost_usd)}</b>
        </div>
        <div className="cs-split">
          <div>
            <span>First draft{drafted ? '' : ' (so far)'}</span>
            <b>{fmtUsd(cost.first_draft.cost_usd)}</b>
            <em>{plural(cost.first_draft.calls, 'model call')}</em>
          </div>
          <div>
            <span>Changes since</span>
            <b>{fmtUsd(cost.changes.cost_usd)}</b>
            <em>{plural(cost.changes.revisions, 'revision')}</em>
          </div>
        </div>
      </div>

      {onAccept && <BudgetCard project={project} estimate={estimate} onAccept={onAccept} />}

      <div className="cost-section-label">First draft</div>
      {firstDraft.length
        ? firstDraft.map((e) => <CostRow key={e.id} entry={e} />)
        : <div className="cost-none">The first draft was created before cost tracking started.</div>}

      <div className="cost-section-label">Changes</div>
      {changes.length
        ? changes.map((e) => <CostRow key={e.id} entry={e} />)
        : <div className="cost-none">No AI changes yet. Each copilot request shows up here with its cost.</div>}

      {hasUnpriced(cost) && (
        <div className="cost-warn">
          <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>
            {plural(cost.total.unpriced_calls, 'call')} used a model with no configured rate
            ({cost.unpriced_models.join(', ')}), so the totals leave it out. Set <code>MODEL_PRICING_JSON</code> on the server to price it.
          </span>
        </div>
      )}

      <div className="cost-foot">
        {allMock
          ? 'This job used the mock provider, which makes no paid API calls.'
          : `Estimated from the token counts the model API reported for each call, priced at Standard-tier rates as of ${cost.pricing_as_of}. Your provider invoice is authoritative.`}
      </div>
    </div>
  )
}
