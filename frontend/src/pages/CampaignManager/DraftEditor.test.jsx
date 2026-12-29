/* @vitest-environment jsdom */
import React from 'react'
import { renderToString } from 'react-dom/server'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DraftEditor } from './DraftEditor'
import { diffWords } from './draftDiff'

afterEach(() => {
  cleanup()
})

const draft = {
  draft_id: 'draft-test-01',
  model: 'gemini-test-model',
  prompt_version: 'prompt-test-v1',
  ai_output: {
    subject: 'Original subject',
    body: 'Hello recruiter, original body.',
    personalization_summary: 'Uses verified role information.',
    claims_used: [{ fact_id: 'FACT-1', claim: 'The role is Software Engineer.' }],
    missing_information_warnings: ['Salary is not present in verified facts.'],
    confidence_note: 'Claims map to supplied facts.'
  }
}

const facts = [{ fact_id: 'FACT-1', label: 'Role', value: 'Software Engineer' }]
const opportunity = { role: 'Software Engineer', company: 'Example Co.', recruiter_name: 'A. Recruiter' }

describe('FE-22 AI Draft Review & Editor', () => {
  it('renders the split workbench and read-only verified opportunity facts', () => {
    const html = renderToString(<DraftEditor draft={draft} facts={facts} opportunity={opportunity} />)

    expect(html).toContain('Verified input facts (read-only)')
    expect(html).toContain('AI draft (editable)')
    expect(html).toContain('Example Co.')
    expect(html).toContain('A. Recruiter')
    expect(html).toContain('FACT-1')
    expect(html).toContain('gemini-test-model')
    expect(html).toContain('prompt-test-v1')
  })

  it('renders claims, personalization summary, and model confidence note', () => {
    const html = renderToString(<DraftEditor draft={draft} facts={facts} opportunity={opportunity} />)

    expect(html).toContain('Claims cited')
    expect(html).toContain('The role is Software Engineer.')
    expect(html).toContain('Uses verified role information.')
    expect(html).toContain('Claims map to supplied facts.')
  })

  it('shows warning acknowledgement controls and blocks approval until checked', () => {
    const html = renderToString(<DraftEditor draft={draft} facts={facts} opportunity={opportunity} />)

    expect(html).toContain('Warnings to acknowledge')
    expect(html).toContain('Salary is not present in verified facts.')
    expect(html.replace(/<!-- -->/g, '')).toContain('Approval blocked: 1 open warning to acknowledge.')
    expect(html).toContain('disabled=""')
  })

  it('flags claims that cite fact IDs absent from the verified facts', () => {
    const invalidDraft = {
      ...draft,
      ai_output: {
        ...draft.ai_output,
        claims_used: [{ fact_id: 'UNKNOWN-9', claim: 'Unverified claim.' }]
      }
    }
    const html = renderToString(<DraftEditor draft={invalidDraft} facts={facts} opportunity={opportunity} />)

    expect(html).toContain('UNKNOWN-9')
    expect(html).toContain('Not in verified facts')
    expect(html).toContain('Claim cites unknown fact ID')
  })

  it('keeps provided human edits separate from the original AI draft', () => {
    const html = renderToString(
      <DraftEditor
        draft={draft}
        facts={facts}
        opportunity={opportunity}
        initialEdits={{ subject: 'Human-edited subject', body: 'Hello recruiter, human-edited body.' }}
      />
    )

    expect(html).toContain('value="Human-edited subject"')
    expect(html).not.toContain('You have unsaved edits.')
    expect(html).toContain('disabled=""')
    expect(draft.ai_output.subject).toBe('Original subject')
    expect(draft.ai_output.body).toBe('Hello recruiter, original body.')
  })

  it('renders an empty-warning state without blocking on nonexistent warnings', () => {
    const noWarningsDraft = {
      ...draft,
      ai_output: { ...draft.ai_output, missing_information_warnings: [] }
    }
    const html = renderToString(<DraftEditor draft={noWarningsDraft} facts={facts} opportunity={opportunity} />)

    expect(html).toContain('No open warnings.')
    expect(html).toContain('Review complete. Approval hand-off is provided by FE-23.')
  })

  it('diffWords identifies inserted and removed words while preserving unchanged text', () => {
    const parts = diffWords('Hello old world', 'Hello new world')

    expect(parts).toEqual([
      { type: 'same', text: 'Hello ' },
      { type: 'del', text: 'old' },
      { type: 'add', text: 'new' },
      { type: 'same', text: ' world' }
    ])
  })

  it('does not call onSave during render', () => {
    const onSave = vi.fn()
    renderToString(<DraftEditor draft={draft} facts={facts} opportunity={opportunity} onSave={onSave} />)
    expect(onSave).not.toHaveBeenCalled()
  })

  it('locks editing, warnings, regenerate, and approval for non-editable draft statuses', () => {
    const onSave = vi.fn()
    const onContinue = vi.fn()
    render(
      <DraftEditor
        draft={{ ...draft, status: 'approved' }}
        facts={facts}
        opportunity={opportunity}
        onSave={onSave}
        onContinue={onContinue}
      />
    )

    expect(screen.getByTestId('draft-readonly-banner').textContent).toContain('approved')
    expect(screen.getByLabelText('Subject').readOnly).toBe(true)
    expect(screen.getByLabelText('Email body').readOnly).toBe(true)
    expect(screen.getByRole('button', { name: 'Save Edits' }).disabled).toBe(true)
    expect(screen.getByRole('button', { name: 'Regenerate Draft' }).disabled).toBe(true)
    expect(screen.getByRole('button', { name: 'Continue to Approval' }).disabled).toBe(true)
    expect(screen.getByRole('checkbox').disabled).toBe(true)
    expect(screen.getByTestId('approval-gate-message').textContent).toContain('read-only')
  })

  it('trims whitespace before saving and syncs with the server-returned values', async () => {
    const onSave = vi.fn().mockResolvedValueOnce({
      ...draft,
      status: 'needs_review',
      edited_subject: 'Trimmed subject',
      edited_body: 'Trimmed body'
    })

    render(
      <DraftEditor
        draft={{ ...draft, status: 'generated', ai_output: { ...draft.ai_output, missing_information_warnings: [] } }}
        facts={facts}
        opportunity={opportunity}
        onSave={onSave}
      />
    )

    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: '  Trimmed subject  ' } })
    fireEvent.change(screen.getByLabelText('Email body'), { target: { value: '  Trimmed body  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save Edits' }))

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith({
        draft_id: draft.draft_id,
        subject: 'Trimmed subject',
        body: 'Trimmed body'
      })
    })

    expect(await screen.findByText('Edits saved to the backend.')).toBeTruthy()
    expect(screen.getByLabelText('Subject').value).toBe('Trimmed subject')
    expect(screen.getByLabelText('Email body').value).toBe('Trimmed body')
    expect(screen.getByTestId('draft-meta').textContent).toContain('Status: needs_review')
  })

  it('retries save without calling onRegenerate when Retry is clicked after a save failure', async () => {
    const onSave = vi.fn()
      .mockRejectedValueOnce(new Error('Network timeout'))
      .mockResolvedValueOnce(undefined)
    const onRegenerate = vi.fn()

    render(
      <DraftEditor
        draft={draft}
        facts={facts}
        opportunity={opportunity}
        onSave={onSave}
        onRegenerate={onRegenerate}
      />
    )

    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'Edited subject' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save Edits' }))

    expect(await screen.findByText('Network timeout')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2))
    expect(onRegenerate).not.toHaveBeenCalled()
    expect(await screen.findByText('Edits saved to the backend.')).toBeTruthy()
  })

  it('requires confirmation before retrying regeneration when human edits exist', async () => {
    const onRegenerate = vi.fn().mockRejectedValueOnce(new Error('Regenerate failed'))

    render(
      <DraftEditor
        draft={draft}
        facts={facts}
        opportunity={opportunity}
        onRegenerate={onRegenerate}
      />
    )

    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'My edits' } })
    fireEvent.click(screen.getByRole('button', { name: 'Regenerate Draft' }))
    fireEvent.click(screen.getByRole('button', { name: /Discard edits & regenerate/i }))

    expect(await screen.findByText('Regenerate failed')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    expect(screen.getByRole('alertdialog', { name: 'Confirm regenerate' })).toBeTruthy()
    expect(onRegenerate).toHaveBeenCalledTimes(1)
  })

  it('shows a clear error when onRegenerate returns an invalid draft payload', async () => {
    const onRegenerate = vi.fn().mockResolvedValueOnce({ draft_id: 'broken', ai_output: {} })

    render(
      <DraftEditor
        draft={draft}
        facts={facts}
        opportunity={opportunity}
        onRegenerate={onRegenerate}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Regenerate Draft' }))

    expect(await screen.findByText('The draft API returned an invalid response.')).toBeTruthy()
    expect(screen.getByLabelText('Subject').value).toBe('Original subject')
  })

  it('diffWords safely handles nullish values and very large inputs without hanging', () => {
    expect(diffWords(null, 'hello')).toEqual([{ type: 'add', text: 'hello' }])

    const largeA = Array.from({ length: 600 }, (_, i) => `old${i}`).join(' ')
    const largeB = Array.from({ length: 600 }, (_, i) => `new${i}`).join(' ')
    const parts = diffWords(`prefix ${largeA} suffix`, `prefix ${largeB} suffix`)

    expect(parts[0]).toEqual({ type: 'same', text: 'prefix ' })
    expect(parts[1]).toEqual({ type: 'del', text: largeA })
    expect(parts[2]).toEqual({ type: 'add', text: largeB })
    expect(parts[3]).toEqual({ type: 'same', text: ' suffix' })
  })
})
