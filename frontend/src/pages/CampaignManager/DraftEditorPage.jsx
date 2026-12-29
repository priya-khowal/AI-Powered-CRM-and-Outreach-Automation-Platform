import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Badge } from '../../components/ui/Badge'
import { Spinner } from '../../components/feedback/Spinner'
import { createDraft, draftsUseMocks, fetchDraft, updateDraft } from '../../api/drafts'
import { DraftEditor } from './DraftEditor'

function getDraftContext(draft) {
  const refs = draft?.input_refs || {}
  const opportunity = refs.opportunity || {}
  const facts = Array.isArray(refs.facts) ? refs.facts : []
  return {
    opportunity: {
      role: opportunity.role || 'Not provided by the campaign workflow',
      company: opportunity.company || 'Not provided by the campaign workflow',
      recruiter_name: opportunity.recruiter_name || 'Not provided by the campaign workflow'
    },
    facts
  }
}

export default function DraftEditorPage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const draftId = searchParams.get('draftId')
  const campaignId = searchParams.get('campaignId')
  const opportunityId = searchParams.get('opportunityId')
  const recipientContactMethodId = searchParams.get('recipientContactMethodId')
  const tone = searchParams.get('tone') || 'hr'

  const hasAnyCampaignParam = Boolean(campaignId || opportunityId || recipientContactMethodId)
  const hasCompleteCampaignContext = Boolean(campaignId && opportunityId && recipientContactMethodId)
  const missingContext = !draftId && !hasCompleteCampaignContext
  const missingCampaignFields = [
    !campaignId && 'campaignId',
    !opportunityId && 'opportunityId',
    !recipientContactMethodId && 'recipientContactMethodId'
  ].filter(Boolean)

  const [draft, setDraft] = useState(null)
  const [editorSessionKey, setEditorSessionKey] = useState(0)
  const [loading, setLoading] = useState(!missingContext)
  const [pageError, setPageError] = useState('')
  const requestSequence = useRef(0)
  const pendingGeneration = useRef({ key: null, promise: null })
  const lastGeneratedDraftIdRef = useRef(null)

  const loadDraft = useCallback(async () => {
    if (missingContext) {
      setLoading(false)
      setPageError('')
      setDraft(null)
      return
    }
    const requestId = ++requestSequence.current
    setLoading(true)
    setPageError('')
    try {
      let result
      if (draftId) {
        result = await fetchDraft(draftId)
      } else {
        const generationKey = [campaignId, opportunityId, recipientContactMethodId, tone].join(':')
        if (pendingGeneration.current.key !== generationKey) {
          pendingGeneration.current = {
            key: generationKey,
            promise: createDraft({ campaignId, opportunityId, recipientContactMethodId, tone })
          }
        }
        result = await pendingGeneration.current.promise
      }
      if (requestId === requestSequence.current) {
        setDraft(result)
        setEditorSessionKey((k) => k + 1)
      }
    } catch (error) {
      // Allow a failed create request to be retried instead of reusing its
      // rejected promise on the next attempt.
      if (!draftId) pendingGeneration.current = { key: null, promise: null }
      if (requestId === requestSequence.current) {
        setPageError(error?.message || 'Unable to load the draft. Please try again.')
        setDraft(null)
      }
    } finally {
      if (requestId === requestSequence.current) setLoading(false)
    }
  }, [missingContext, draftId, campaignId, opportunityId, recipientContactMethodId, tone])

  useEffect(() => {
    if (draftId && draftId === lastGeneratedDraftIdRef.current) {
      return
    }
    lastGeneratedDraftIdRef.current = null
    loadDraft()
    return () => { requestSequence.current += 1 }
  }, [draftId, loadDraft])

  async function handleSave({ draft_id, subject, body }) {
    const updated = await updateDraft({ draftId: draft_id, subject, body })
    setDraft((current) => current ? { ...current, ...updated } : updated)
    return updated
  }

  function handleDraftGenerated(next) {
    lastGeneratedDraftIdRef.current = next.draft_id
    setDraft(next)
    const nextParams = new URLSearchParams(searchParams)
    nextParams.set('draftId', next.draft_id)
    setSearchParams(nextParams, { replace: true })
  }

  function handleContinue(payload) {
    navigate('/campaigns/approval', {
      state: {
        ...payload,
        campaign_id: draft?.campaign_id || campaignId || undefined,
        opportunity_id: draft?.opportunity_id || opportunityId || undefined,
        recipient_contact_method_id: draft?.recipient_contact_method_id || recipientContactMethodId || undefined
      }
    })
  }

  const context = getDraftContext(draft)

  return (
    <div style={{ padding: 'var(--space-6)', maxWidth: '1440px', margin: '0 auto' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-3)', marginBottom: 'var(--space-4)' }}>
        <div>
          <Link to="/pipeline" style={{ color: 'var(--color-primary)', fontSize: '13px', textDecoration: 'none' }}>
            ← Lead Pipeline
          </Link>
          <h1 style={{ margin: '8px 0 0', fontSize: '22px', color: 'var(--color-text-main)' }}>AI Draft Review &amp; Editor</h1>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--space-2)' }}>
          <Link to="/campaigns/approval" style={{ color: 'var(--color-primary)', fontSize: '13px', textDecoration: 'none' }}>
            Approval Screen →
          </Link>
          <Link to="/campaigns/outcomes" style={{ color: 'var(--color-primary)', fontSize: '13px', textDecoration: 'none' }}>
            Outcomes →
          </Link>
          <Badge variant={draftsUseMocks ? 'warning' : 'success'}>
            {draftsUseMocks ? 'Mock fallback enabled' : 'Backend API mode'}
          </Badge>
        </div>
      </div>

      {loading && (
        <div role="status" style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '24px' }}>
          <Spinner /> Loading draft from {draftsUseMocks ? 'mock fallback' : 'backend'}...
        </div>
      )}

      {!loading && missingContext && (
        <div
          role="status"
          data-testid="draft-missing-context"
          style={{
            padding: '24px',
            backgroundColor: 'var(--color-bg-surface)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-md)',
            color: 'var(--color-text-main)'
          }}
        >
          <h2 style={{ margin: '0 0 8px', fontSize: '18px' }}>
            {hasAnyCampaignParam ? 'Incomplete draft context' : 'No draft selected yet'}
          </h2>
          <p style={{ margin: '0 0 12px', fontSize: '14px', color: 'var(--color-text-muted)' }}>
            {hasAnyCampaignParam
              ? `Missing required query parameter${missingCampaignFields.length === 1 ? '' : 's'}: ${missingCampaignFields.join(', ')}.`
              : 'Open this screen from the campaign workflow with a draftId, or provide campaignId, opportunityId, and recipientContactMethodId to generate a new draft.'}
          </p>
          <p style={{ margin: '0 0 16px', fontSize: '13px', color: 'var(--color-text-muted)' }}>
            Example: <code>/campaigns?draftId=&lt;draft-uuid&gt;</code>
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)', fontSize: '14px' }}>
            <Link to="/pipeline" style={{ color: 'var(--color-primary)', textDecoration: 'none' }}>
              Go to Lead Pipeline
            </Link>
            <Link to="/campaigns/approval" style={{ color: 'var(--color-primary)', textDecoration: 'none' }}>
              Open Campaign Approval (FE-23)
            </Link>
            <Link to="/campaigns/outcomes" style={{ color: 'var(--color-primary)', textDecoration: 'none' }}>
              Open Campaign Outcomes (FE-25)
            </Link>
          </div>
        </div>
      )}

      {!loading && !missingContext && pageError && (
        <div role="alert" style={{ padding: '16px', border: '1px solid var(--color-danger)', borderRadius: 'var(--radius-md)', color: 'var(--color-text-main)' }}>
          <p style={{ marginTop: 0 }}>{pageError}</p>
          <button type="button" onClick={loadDraft} style={{ cursor: 'pointer' }}>Retry</button>
        </div>
      )}

      {!loading && !missingContext && draft && (
        <DraftEditor
          key={editorSessionKey}
          draft={draft}
          initialEdits={
            typeof draft.edited_subject === 'string' && typeof draft.edited_body === 'string'
              ? { subject: draft.edited_subject, body: draft.edited_body }
              : undefined
          }
          opportunity={context.opportunity}
          facts={context.facts}
          campaignId={draft.campaign_id || campaignId}
          opportunityId={draft.opportunity_id || opportunityId}
          recipientContactMethodId={draft.recipient_contact_method_id || recipientContactMethodId}
          tone={tone}
          onSave={handleSave}
          onDraftGenerated={handleDraftGenerated}
          onContinue={handleContinue}
        />
      )}
    </div>
  )
}
