/* @vitest-environment jsdom */
import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import DraftEditorPage from './DraftEditorPage'
import { createDraft, fetchDraft, updateDraft } from '../../api/drafts'

vi.mock('../../api/drafts', () => ({
  createDraft: vi.fn(),
  draftsUseMocks: false,
  fetchDraft: vi.fn(),
  updateDraft: vi.fn()
}))

const savedDraft = {
  draft_id: '00000000-0000-4000-8000-000000000001',
  campaign_id: '00000000-0000-4000-8000-000000000002',
  opportunity_id: '00000000-0000-4000-8000-000000000003',
  recipient_contact_method_id: '00000000-0000-4000-8000-000000000004',
  model: 'server-template',
  prompt_version: 'draft-template-v1',
  ai_output: {
    subject: 'Original subject',
    body: 'Original body',
    personalization_summary: 'Grounded summary',
    claims_used: [],
    missing_information_warnings: [],
    confidence_note: 'Grounded confidence note'
  },
  edited_subject: null,
  edited_body: null,
  input_refs: { opportunity: { role: 'Engineer', company: 'Example Co', recruiter_name: 'Recruiter' }, facts: [] }
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={[`/campaigns?draftId=${savedDraft.draft_id}`]}>
      <Routes>
        <Route path="/campaigns" element={<DraftEditorPage />} />
      </Routes>
    </MemoryRouter>
  )
}
describe('FE-22 DraftEditorPage backend integration', () => {
  afterEach(() => {
    cleanup()
  })

  beforeEach(() => {
    vi.clearAllMocks()
    fetchDraft.mockResolvedValue(savedDraft)
    updateDraft.mockResolvedValue({
      ...savedDraft,
      edited_subject: 'Updated subject',
      edited_body: 'Updated body',
      status: 'needs_review'
    })
  })

  it('creates a persisted draft when campaign context is supplied', async () => {
    const { createDraft } = await import('../../api/drafts')
    createDraft.mockResolvedValue(savedDraft)
    render(
      <MemoryRouter initialEntries={[`/campaigns?campaignId=${savedDraft.campaign_id}&opportunityId=${savedDraft.opportunity_id}&recipientContactMethodId=${savedDraft.recipient_contact_method_id}`]}>
        <Routes>
          <Route path="/campaigns" element={<DraftEditorPage />} />
        </Routes>
      </MemoryRouter>
    )

    expect(await screen.findByDisplayValue('Original subject')).toBeTruthy()
    expect(createDraft).toHaveBeenCalledWith({
      campaignId: savedDraft.campaign_id,
      opportunityId: savedDraft.opportunity_id,
      recipientContactMethodId: savedDraft.recipient_contact_method_id,
      tone: 'hr'
    })
  })

  it('allows retrying draft creation after a backend failure', async () => {
    const { createDraft } = await import('../../api/drafts')
    createDraft
      .mockRejectedValueOnce(new Error('Temporary backend failure'))
      .mockResolvedValueOnce(savedDraft)

    render(
      <MemoryRouter initialEntries={[`/campaigns?campaignId=${savedDraft.campaign_id}&opportunityId=${savedDraft.opportunity_id}&recipientContactMethodId=${savedDraft.recipient_contact_method_id}`]}>
        <Routes>
          <Route path="/campaigns" element={<DraftEditorPage />} />
        </Routes>
      </MemoryRouter>
    )

    expect(await screen.findByText('Temporary backend failure')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    expect(await screen.findByDisplayValue('Original subject')).toBeTruthy()
    expect(createDraft).toHaveBeenCalledTimes(2)
  })

  it('loads the persisted draft from the API and saves edits through the API', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    renderPage()

    expect(await screen.findByDisplayValue('Original subject')).toBeTruthy()
    expect(fetchDraft).toHaveBeenCalledWith(savedDraft.draft_id)

    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'Updated subject' } })
    fireEvent.change(screen.getByLabelText('Email body'), { target: { value: 'Updated body' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save Edits' }))

    await waitFor(() => {
      expect(updateDraft).toHaveBeenCalledWith({
        draftId: savedDraft.draft_id,
        subject: 'Updated subject',
        body: 'Updated body'
      })
    })
    expect(await screen.findByText('Edits saved to the backend.')).toBeTruthy()
    expect(setItem).not.toHaveBeenCalled()
    setItem.mockRestore()
  })

  it('keeps acknowledged warnings and saved status intact and syncs URL after regenerating a draft', async () => {
    const regeneratedDraft = {
      ...savedDraft,
      draft_id: '00000000-0000-4000-8000-000000000099',
      ai_output: {
        ...savedDraft.ai_output,
        subject: 'Regenerated subject',
        body: 'Regenerated body',
        missing_information_warnings: ['Salary was missing from verified facts.']
      }
    }
    createDraft.mockResolvedValueOnce(regeneratedDraft)
    updateDraft.mockResolvedValueOnce({
      ...regeneratedDraft,
      edited_subject: 'Edited regenerated subject',
      edited_body: 'Regenerated body',
      status: 'needs_review'
    })

    let latestSearch = ''
    function LocationObserver() {
      latestSearch = useLocation().search
      return null
    }

    render(
      <MemoryRouter initialEntries={[`/campaigns?draftId=${savedDraft.draft_id}`]}>
        <LocationObserver />
        <Routes>
          <Route path="/campaigns" element={<DraftEditorPage />} />
        </Routes>
      </MemoryRouter>
    )

    expect(await screen.findByDisplayValue('Original subject')).toBeTruthy()
    expect(fetchDraft).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Regenerate Draft' }))

    expect(await screen.findByDisplayValue('Regenerated subject')).toBeTruthy()
    expect(screen.getByText('New draft generated. Please review the warnings again.')).toBeTruthy()
    expect(latestSearch).toContain(`draftId=${regeneratedDraft.draft_id}`)
    expect(fetchDraft).toHaveBeenCalledTimes(1)

    const warningCheckbox = screen.getByRole('checkbox')
    fireEvent.click(warningCheckbox)
    expect(warningCheckbox.checked).toBe(true)

    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'Edited regenerated subject' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save Edits' }))

    await waitFor(() => {
      expect(updateDraft).toHaveBeenCalledWith({
        draftId: regeneratedDraft.draft_id,
        subject: 'Edited regenerated subject',
        body: 'Regenerated body'
      })
    })
    expect(await screen.findByText('Edits saved to the backend.')).toBeTruthy()
    expect(screen.getByRole('checkbox').checked).toBe(true)
    expect(fetchDraft).toHaveBeenCalledTimes(1)
  })

  it('shows a helpful empty state without Retry when opened without draft context', () => {
    render(
      <MemoryRouter initialEntries={['/campaigns']}>
        <Routes>
          <Route path="/campaigns" element={<DraftEditorPage />} />
        </Routes>
      </MemoryRouter>
    )

    expect(screen.getByTestId('draft-missing-context').textContent).toContain('No draft selected yet')
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
    expect(screen.getByRole('link', { name: '← Lead Pipeline' }).getAttribute('href')).toBe('/pipeline')
    expect(fetchDraft).not.toHaveBeenCalled()
    expect(createDraft).not.toHaveBeenCalled()
  })

  it('lists missing query parameters when only partial campaign context is supplied', () => {
    render(
      <MemoryRouter initialEntries={[`/campaigns?campaignId=${savedDraft.campaign_id}`]}>
        <Routes>
          <Route path="/campaigns" element={<DraftEditorPage />} />
        </Routes>
      </MemoryRouter>
    )

    const banner = screen.getByTestId('draft-missing-context')
    expect(banner.textContent).toContain('Incomplete draft context')
    expect(banner.textContent).toContain('opportunityId')
    expect(banner.textContent).toContain('recipientContactMethodId')
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
  })

  it('navigates to /campaigns/approval with draft payload when Continue to Approval is clicked', async () => {
    let approvalState = null
    function ApprovalStub() {
      approvalState = useLocation().state
      return <div>Approval Screen Loaded</div>
    }

    render(
      <MemoryRouter initialEntries={[`/campaigns?draftId=${savedDraft.draft_id}`]}>
        <Routes>
          <Route path="/campaigns" element={<DraftEditorPage />} />
          <Route path="/campaigns/approval" element={<ApprovalStub />} />
        </Routes>
      </MemoryRouter>
    )

    expect(await screen.findByDisplayValue('Original subject')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Continue to Approval' }))

    expect(await screen.findByText('Approval Screen Loaded')).toBeTruthy()
    expect(approvalState).toMatchObject({
      draft_id: savedDraft.draft_id,
      subject: 'Original subject',
      body: 'Original body',
      was_edited: false,
      campaign_id: savedDraft.campaign_id,
      opportunity_id: savedDraft.opportunity_id,
      recipient_contact_method_id: savedDraft.recipient_contact_method_id
    })
  })
})
