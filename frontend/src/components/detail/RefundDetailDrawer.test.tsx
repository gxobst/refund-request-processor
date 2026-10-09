import * as React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RefundDetailDrawer } from './RefundDetailDrawer'
import * as refundService from '@/services/refundService'
import type { RefundRecord } from '@/types/api'

vi.mock('@/services/refundService', () => ({
  getRefundById: vi.fn(),
  uploadEvidence: vi.fn(),
}))

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        gcTime: 0,
      },
    },
  })
}

function renderWithClient(ui: React.ReactElement, client = createTestQueryClient()) {
  return {
    ...render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>),
    client,
  }
}

const mockDetailRecord: RefundRecord = {
  refundId: 'ref-12345',
  orderId: 'ORD-9876',
  customerRequestText: 'Vase arrived shattered into pieces inside shipping box.',
  status: 'completed',
  decision: 'auto_approve',
  confidenceScore: 0.96,
  category: 'damaged',
  reasoning: 'Category damaged meets 30-day window rule. Refund auto-approved.',
  createdAt: '2026-09-28T10:00:00Z',
  updatedAt: '2026-09-28T10:01:00Z',
  matchedPolicyRule: {
    policyName: 'standard_30_day_damaged',
    action: 'auto_approve',
    returnRequired: false,
  },
  approvalEmailText: 'Dear Customer, your refund of $85.50 has been approved.',
  denialEmailText: null,
  clarificationEmailText: null,
} as unknown as RefundRecord

const mockOverriddenRecord: RefundRecord = {
  refundId: 'ref-99999',
  orderId: 'ORD-5555',
  customerRequestText: 'High priority customer inquiry.',
  status: 'escalated',
  decision: 'escalate',
  confidenceScore: 0.45,
  category: 'late_delivery',
  reasoning: 'Order was high amount and exceeded automatic approval threshold.',
  overrideDecision: 'approve',
  overrideReason: 'Approved as a one-time customer courtesy by supervisor.',
  overriddenAt: '2026-09-28T12:00:00Z',
  createdAt: '2026-09-28T11:00:00Z',
  updatedAt: '2026-09-28T12:00:00Z',
  matchedPolicyRule: {
    policyName: 'standard_late_delivery',
    action: 'manual_review',
    returnRequired: false,
  },
  denialEmailText: 'Your refund request has been denied per policy.',
} as unknown as RefundRecord

describe('RefundDetailDrawer component', () => {
  const originalCreateObjectURL = window.URL?.createObjectURL
  const originalRevokeObjectURL = window.URL?.revokeObjectURL
  const originalImage = window.Image
  const originalGetContext = HTMLCanvasElement.prototype.getContext
  const originalToBlob = HTMLCanvasElement.prototype.toBlob

  let mockImageWidth = 800
  let mockImageHeight = 600
  let mockImageShouldFail = false

  class TestMockImage {
    naturalWidth = 0
    naturalHeight = 0
    width = 0
    height = 0
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    private _src = ''

    set src(value: string) {
      this._src = value
      queueMicrotask(() => {
        if (mockImageShouldFail) {
          this.onerror?.()
        } else {
          this.naturalWidth = mockImageWidth
          this.naturalHeight = mockImageHeight
          this.width = mockImageWidth
          this.height = mockImageHeight
          this.onload?.()
        }
      })
    }

    get src() {
      return this._src
    }
  }

  beforeEach(() => {
    vi.clearAllMocks()
    vi.useRealTimers()
    mockImageWidth = 800
    mockImageHeight = 600
    mockImageShouldFail = false

    window.URL.createObjectURL = vi.fn().mockReturnValue('blob:http://localhost/mock-blob-uuid')
    window.URL.revokeObjectURL = vi.fn()
    // @ts-expect-error Mocking Image constructor
    window.Image = TestMockImage

    HTMLCanvasElement.prototype.getContext = vi.fn().mockImplementation(function () {
      return {
        drawImage: vi.fn(),
      }
    })

    HTMLCanvasElement.prototype.toBlob = vi.fn().mockImplementation(function (
      cb: (blob: Blob | null) => void
    ) {
      cb(new Blob(['compressed-image-bytes'], { type: 'image/jpeg' }))
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    if (originalCreateObjectURL) {
      window.URL.createObjectURL = originalCreateObjectURL
    }
    if (originalRevokeObjectURL) {
      window.URL.revokeObjectURL = originalRevokeObjectURL
    }
    if (originalImage) {
      window.Image = originalImage
    }
    HTMLCanvasElement.prototype.getContext = originalGetContext
    HTMLCanvasElement.prototype.toBlob = originalToBlob
  })

  it('does not render content when isOpen is false', () => {
    renderWithClient(
      <RefundDetailDrawer refundId="ref-12345" isOpen={false} onClose={vi.fn()} />
    )

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByTestId('detail-refund-id')).not.toBeInTheDocument()
  })

  it('renders drawer and calls onClose on Escape key, close button, and backdrop click', async () => {
    vi.mocked(refundService.getRefundById).mockResolvedValue(mockDetailRecord)
    const handleClose = vi.fn()

    renderWithClient(
      <RefundDetailDrawer refundId="ref-12345" isOpen={true} onClose={handleClose} />
    )

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument()
    })

    // 1. Escape key
    fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' })
    expect(handleClose).toHaveBeenCalledTimes(1)

    // 2. Close button
    const closeBtn = screen.getByTestId('drawer-close-button')
    fireEvent.click(closeBtn)
    expect(handleClose).toHaveBeenCalledTimes(2)

    // 3. Backdrop click
    const backdrop = screen.getByTestId('drawer-backdrop')
    fireEvent.click(backdrop)
    expect(handleClose).toHaveBeenCalledTimes(3)
  })

  it('renders loading skeleton while query is resolving', () => {
    vi.mocked(refundService.getRefundById).mockReturnValue(new Promise(() => {}))

    renderWithClient(
      <RefundDetailDrawer refundId="ref-12345" isOpen={true} onClose={vi.fn()} />
    )

    expect(screen.getByTestId('detail-loading-skeleton')).toBeInTheDocument()
  })

  it('renders all inspection sections: header, intake, classification, policy check, reasoning, and email previews', async () => {
    vi.mocked(refundService.getRefundById).mockResolvedValue(mockDetailRecord)

    renderWithClient(
      <RefundDetailDrawer refundId="ref-12345" isOpen={true} onClose={vi.fn()}>
        <div data-testid="test-child-slot">Evidence Gallery Extension</div>
      </RefundDetailDrawer>
    )

    await waitFor(() => {
      expect(screen.getByTestId('detail-refund-id')).toHaveTextContent('ref-12345')
      expect(screen.getByText(/Order ORD-9876/i)).toBeInTheDocument()
    })

    // Header badges
    expect(screen.getAllByText('Completed').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('Auto Approved')).toBeInTheDocument()

    // Customer Intake
    expect(screen.getByTestId('section-customer-intake')).toBeInTheDocument()
    expect(
      screen.getByText(/Vase arrived shattered into pieces inside shipping box/i)
    ).toBeInTheDocument()

    // Classification
    expect(screen.getByTestId('section-classification')).toBeInTheDocument()
    expect(screen.getByText('damaged')).toBeInTheDocument()
    expect(screen.getByText('96%')).toBeInTheDocument()

    // Policy Rule Validation
    expect(screen.getByTestId('section-policy-check')).toBeInTheDocument()
    expect(screen.getByText('standard_30_day_damaged')).toBeInTheDocument()

    // Decision Reasoning Callout
    expect(screen.getByTestId('section-decision-reasoning')).toBeInTheDocument()
    expect(
      screen.getByText(/Category damaged meets 30-day window rule\. Refund auto-approved\./i)
    ).toBeInTheDocument()

    // Customer Email Drafts
    expect(screen.getByTestId('section-email-previews')).toBeInTheDocument()
    expect(
      screen.getByText(/Dear Customer, your refund of \$85\.50 has been approved\./i)
    ).toBeInTheDocument()

    // Child slot rendered
    expect(screen.getByTestId('test-child-slot')).toBeInTheDocument()
    expect(screen.getByText('Evidence Gallery Extension')).toBeInTheDocument()
  })

  it('renders supervisor override banner when override decision details are present', async () => {
    vi.mocked(refundService.getRefundById).mockResolvedValue(mockOverriddenRecord)

    renderWithClient(
      <RefundDetailDrawer refundId="ref-99999" isOpen={true} onClose={vi.fn()} />
    )

    await waitFor(() => {
      expect(screen.getByTestId('supervisor-override-banner')).toBeInTheDocument()
    })

    expect(screen.getByText(/Supervisor Decision Override/i)).toBeInTheDocument()
    expect(screen.getByText(/Overridden to:/i)).toBeInTheDocument()
    expect(
      screen.getByText(/Approved as a one-time customer courtesy by supervisor/i)
    ).toBeInTheDocument()
  })

  it('switches email draft tabs and renders placeholder when draft is missing', async () => {
    vi.mocked(refundService.getRefundById).mockResolvedValue(mockDetailRecord)

    renderWithClient(
      <RefundDetailDrawer refundId="ref-12345" isOpen={true} onClose={vi.fn()} />
    )

    await waitFor(() => {
      expect(
        screen.getByText(/Dear Customer, your refund of \$85\.50 has been approved\./i)
      ).toBeInTheDocument()
    })

    // Click Denial Draft tab
    const denialTab = screen.getByRole('button', { name: /denial draft/i })
    fireEvent.click(denialTab)

    expect(
      screen.getByText(/no email generated for this workflow state/i)
    ).toBeInTheDocument()

    // Click Clarification Draft tab
    const clarifyTab = screen.getByRole('button', { name: /clarification draft/i })
    fireEvent.click(clarifyTab)

    expect(
      screen.getByText(/no email generated for this workflow state/i)
    ).toBeInTheDocument()
  })

  it('triggers onTriggerOverride and onTriggerRequestProof callbacks when action buttons are clicked', async () => {
    vi.mocked(refundService.getRefundById).mockResolvedValue(mockOverriddenRecord)
    const handleOverride = vi.fn()
    const handleRequestProof = vi.fn()

    renderWithClient(
      <RefundDetailDrawer
        refundId="ref-99999"
        isOpen={true}
        onClose={vi.fn()}
        onTriggerOverride={handleOverride}
        onTriggerRequestProof={handleRequestProof}
      />
    )

    await waitFor(() => {
      expect(screen.getByTestId('supervisor-override-banner')).toBeInTheDocument()
    })

    // Click Manual Override
    const overrideBtn = screen.getByRole('button', { name: /manual override/i })
    fireEvent.click(overrideBtn)
    expect(handleOverride).toHaveBeenCalledWith('ref-99999')

    // Click Request Proof (enabled because status is escalated)
    const proofBtn = screen.getByRole('button', { name: /request proof/i })
    expect(proofBtn).not.toBeDisabled()
    fireEvent.click(proofBtn)
    expect(handleRequestProof).toHaveBeenCalledWith('ref-99999')
  })

  it('renders RFC 9457 error banner and calls refetch when retry is clicked', async () => {
    const errorWithProblem = Object.assign(new Error('Record not found'), {
      problem: {
        title: 'Refund Not Found',
        detail: 'The requested refund record ref-error was not found in the database.',
      },
    })

    vi.mocked(refundService.getRefundById).mockRejectedValueOnce(errorWithProblem)

    renderWithClient(
      <RefundDetailDrawer refundId="ref-error" isOpen={true} onClose={vi.fn()} />
    )

    await waitFor(() => {
      expect(screen.getByTestId('detail-error-banner')).toBeInTheDocument()
    })

    expect(screen.getByText('Refund Not Found')).toBeInTheDocument()
    expect(
      screen.getByText(
        'The requested refund record ref-error was not found in the database.'
      )
    ).toBeInTheDocument()

    // Test retry button
    vi.mocked(refundService.getRefundById).mockResolvedValueOnce(mockDetailRecord)
    const retryBtn = screen.getByRole('button', { name: /retry/i })
    fireEvent.click(retryBtn)

    await waitFor(() => {
      expect(screen.getByTestId('detail-refund-id')).toHaveTextContent('ref-12345')
    })
    expect(screen.queryByTestId('detail-error-banner')).not.toBeInTheDocument()
  })

  it('renders Submit Clarification button when status is awaiting_clarification and triggers onTriggerClarify', async () => {
    const mockAwaitingClarification: RefundRecord = {
      ...mockDetailRecord,
      refundId: 'ref-clarify-77',
      status: 'awaiting_clarification',
      decision: 'escalate',
    } as unknown as RefundRecord

    vi.mocked(refundService.getRefundById).mockResolvedValue(mockAwaitingClarification)
    const handleClarify = vi.fn()

    renderWithClient(
      <RefundDetailDrawer
        refundId="ref-clarify-77"
        isOpen={true}
        onClose={vi.fn()}
        onTriggerClarify={handleClarify}
      />
    )

    await waitFor(() => {
      const clarifyBtn = screen.getByTestId('drawer-clarify-button')
      expect(clarifyBtn).toBeInTheDocument()
      expect(clarifyBtn).not.toBeDisabled()
    })

    const clarifyBtn = screen.getByTestId('drawer-clarify-button')
    fireEvent.click(clarifyBtn)
    expect(handleClarify).toHaveBeenCalledWith('ref-clarify-77')
  })

  it('displays clarification prompt when clarification_prompt is populated and clarification_email_text is null', async () => {
    const mockClarificationRecord = {
      ...mockDetailRecord,
      refundId: 'ref-clarify-prompt-1',
      status: 'awaiting_clarification',
      clarification_prompt: 'Please provide clear photos of the shipping packaging and damage.',
      clarification_email_text: null,
      clarificationEmailText: null,
    } as unknown as RefundRecord

    vi.mocked(refundService.getRefundById).mockResolvedValue(mockClarificationRecord)

    renderWithClient(
      <RefundDetailDrawer refundId="ref-clarify-prompt-1" isOpen={true} onClose={vi.fn()} />
    )

    await waitFor(() => {
      expect(screen.getByTestId('email-draft-container')).toHaveTextContent(
        'Please provide clear photos of the shipping packaging and damage.'
      )
    })
    expect(screen.getByTestId('email-draft-preview')).toHaveTextContent(
      'Please provide clear photos of the shipping packaging and damage.'
    )
  })

  it('automatically defaults the active email tab to clarification when status is awaiting_clarification', async () => {
    const mockAwaitingRecord = {
      ...mockDetailRecord,
      refundId: 'ref-clarify-tab-1',
      status: 'awaiting_clarification',
      clarificationPrompt: 'Please upload additional evidence regarding the defect.',
      approvalEmailText: 'Approval text should not be initially shown',
    } as unknown as RefundRecord

    vi.mocked(refundService.getRefundById).mockResolvedValue(mockAwaitingRecord)

    renderWithClient(
      <RefundDetailDrawer refundId="ref-clarify-tab-1" isOpen={true} onClose={vi.fn()} />
    )

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /clarification draft/i })).toHaveClass(
        'bg-white'
      )
    })

    expect(screen.getByTestId('email-draft-container')).toHaveTextContent(
      'Please upload additional evidence regarding the defect.'
    )
    expect(
      screen.queryByText('Approval text should not be initially shown')
    ).not.toBeInTheDocument()
  })

  it('defaults active email tab to approval for statuses other than awaiting_clarification', async () => {
    const mockPendingRecord = {
      ...mockDetailRecord,
      refundId: 'ref-pending-tab-1',
      status: 'pending',
      approvalEmailText: 'Approval draft for pending record.',
      clarificationPrompt: 'Some clarification prompt.',
    } as unknown as RefundRecord

    vi.mocked(refundService.getRefundById).mockResolvedValue(mockPendingRecord)

    renderWithClient(
      <RefundDetailDrawer refundId="ref-pending-tab-1" isOpen={true} onClose={vi.fn()} />
    )

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /approval draft/i })).toHaveClass('bg-white')
    })

    expect(screen.getByTestId('email-draft-container')).toHaveTextContent(
      'Approval draft for pending record.'
    )
  })

  it('copies active draft text to clipboard and displays visual confirmation', async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator, {
      clipboard: {
        writeText: writeTextMock,
      },
    })

    const mockRecordWithDraft = {
      ...mockDetailRecord,
      refundId: 'ref-copy-test-1',
      status: 'completed',
      approvalEmailText: 'Dear Customer, your refund of $85.50 has been approved.',
    } as unknown as RefundRecord

    vi.mocked(refundService.getRefundById).mockResolvedValue(mockRecordWithDraft)

    renderWithClient(
      <RefundDetailDrawer refundId="ref-copy-test-1" isOpen={true} onClose={vi.fn()} />
    )

    await waitFor(() => {
      expect(screen.getByTestId('copy-email-draft-button')).toBeInTheDocument()
    })

    const copyBtn = screen.getByTestId('copy-email-draft-button')
    expect(copyBtn).toHaveTextContent('Copy Draft')

    vi.useFakeTimers()

    await act(async () => {
      fireEvent.click(copyBtn)
    })

    expect(writeTextMock).toHaveBeenCalledWith(
      'Dear Customer, your refund of $85.50 has been approved.'
    )
    expect(screen.getByTestId('copy-email-draft-button')).toHaveTextContent('Copied!')

    // Fast-forward timer to verify confirmation reverts after 2000ms
    act(() => {
      vi.advanceTimersByTime(2000)
    })

    expect(screen.getByTestId('copy-email-draft-button')).toHaveTextContent('Copy Draft')

    vi.useRealTimers()
  })

  it('omits copy draft button when active email tab has no draft content', async () => {
    const mockEmptyDraftRecord = {
      ...mockDetailRecord,
      refundId: 'ref-empty-draft-1',
      status: 'completed',
      approvalEmailText: null,
      denialEmailText: null,
      clarificationEmailText: null,
      clarificationPrompt: null,
    } as unknown as RefundRecord

    vi.mocked(refundService.getRefundById).mockResolvedValue(mockEmptyDraftRecord)

    renderWithClient(
      <RefundDetailDrawer refundId="ref-empty-draft-1" isOpen={true} onClose={vi.fn()} />
    )

    await waitFor(() => {
      expect(screen.getByTestId('email-draft-container')).toBeInTheDocument()
    })

    expect(screen.queryByTestId('copy-email-draft-button')).not.toBeInTheDocument()
    expect(
      screen.getByText(/no email generated for this workflow state/i)
    ).toBeInTheDocument()
  })

  it('renders upload-evidence-button in the Evidence section when drawer is open', async () => {
    vi.mocked(refundService.getRefundById).mockResolvedValue(mockDetailRecord)

    renderWithClient(
      <RefundDetailDrawer refundId="ref-12345" isOpen={true} onClose={vi.fn()} />
    )

    await waitFor(() => {
      expect(screen.getByTestId('section-evidence')).toBeInTheDocument()
    })

    const uploadBtn = screen.getByTestId('upload-evidence-button')
    expect(uploadBtn).toBeInTheDocument()
    expect(uploadBtn).toHaveTextContent(/upload evidence/i)
    expect(uploadBtn).not.toBeDisabled()

    const fileInput = screen.getByTestId('evidence-file-input')
    expect(fileInput).toHaveAttribute('accept', 'image/png,image/jpeg,image/jpg,image/webp')

    // Clicking upload button triggers click on hidden file input
    const clickSpy = vi.spyOn(fileInput, 'click')
    fireEvent.click(uploadBtn)
    expect(clickSpy).toHaveBeenCalled()
  })

  it('shows evidence-dimension-error and blocks upload when image resolution is below 50x50', async () => {
    vi.mocked(refundService.getRefundById).mockResolvedValue(mockDetailRecord)
    mockImageWidth = 30
    mockImageHeight = 40

    renderWithClient(
      <RefundDetailDrawer refundId="ref-12345" isOpen={true} onClose={vi.fn()} />
    )

    await waitFor(() => {
      expect(screen.getByTestId('upload-evidence-button')).toBeInTheDocument()
    })

    const tinyFile = new File(['dummy-bytes'], 'tiny_photo.png', { type: 'image/png' })
    const fileInput = screen.getByTestId('evidence-file-input')

    fireEvent.change(fileInput, { target: { files: [tinyFile] } })

    await waitFor(() => {
      expect(screen.getByTestId('evidence-dimension-error')).toBeInTheDocument()
    })

    expect(screen.getByTestId('evidence-dimension-error')).toHaveTextContent(
      /below minimum required resolution of 50x50 pixels/i
    )
    expect(refundService.uploadEvidence).not.toHaveBeenCalled()
  })

  it('shows evidence-dimension-error and blocks upload when image resolution exceeds 8192x8192', async () => {
    vi.mocked(refundService.getRefundById).mockResolvedValue(mockDetailRecord)
    mockImageWidth = 9000
    mockImageHeight = 8500

    renderWithClient(
      <RefundDetailDrawer refundId="ref-12345" isOpen={true} onClose={vi.fn()} />
    )

    await waitFor(() => {
      expect(screen.getByTestId('upload-evidence-button')).toBeInTheDocument()
    })

    const hugeFile = new File(['dummy-bytes'], 'huge_photo.jpg', { type: 'image/jpeg' })
    const fileInput = screen.getByTestId('evidence-file-input')

    fireEvent.change(fileInput, { target: { files: [hugeFile] } })

    await waitFor(() => {
      expect(screen.getByTestId('evidence-dimension-error')).toBeInTheDocument()
    })

    expect(screen.getByTestId('evidence-dimension-error')).toHaveTextContent(
      /exceed maximum allowed resolution of 8192x8192 pixels/i
    )
    expect(refundService.uploadEvidence).not.toHaveBeenCalled()
  })

  it('blocks upload and displays evidence-upload-error when file exceeds 5MB limit', async () => {
    vi.mocked(refundService.getRefundById).mockResolvedValue(mockDetailRecord)

    renderWithClient(
      <RefundDetailDrawer refundId="ref-12345" isOpen={true} onClose={vi.fn()} />
    )

    await waitFor(() => {
      expect(screen.getByTestId('upload-evidence-button')).toBeInTheDocument()
    })

    // Create a 6MB dummy file
    const oversizedFile = new File([new ArrayBuffer(6 * 1024 * 1024)], 'giant_photo.jpg', {
      type: 'image/jpeg',
    })
    const fileInput = screen.getByTestId('evidence-file-input')

    fireEvent.change(fileInput, { target: { files: [oversizedFile] } })

    await waitFor(() => {
      expect(screen.getByTestId('evidence-upload-error')).toBeInTheDocument()
    })

    expect(screen.getByTestId('evidence-upload-error')).toHaveTextContent(/5MB maximum limit/i)
    expect(refundService.uploadEvidence).not.toHaveBeenCalled()
  })

  it('blocks upload and displays evidence-upload-error when file is a non-image type', async () => {
    vi.mocked(refundService.getRefundById).mockResolvedValue(mockDetailRecord)

    renderWithClient(
      <RefundDetailDrawer refundId="ref-12345" isOpen={true} onClose={vi.fn()} />
    )

    await waitFor(() => {
      expect(screen.getByTestId('upload-evidence-button')).toBeInTheDocument()
    })

    const pdfFile = new File(['%PDF-1.4 dummy'], 'claim_receipt.pdf', {
      type: 'application/pdf',
    })
    const fileInput = screen.getByTestId('evidence-file-input')

    fireEvent.change(fileInput, { target: { files: [pdfFile] } })

    await waitFor(() => {
      expect(screen.getByTestId('evidence-upload-error')).toBeInTheDocument()
    })

    expect(screen.getByTestId('evidence-upload-error')).toHaveTextContent(
      /only image files \(\.png, \.jpg, \.jpeg, \.webp\) are supported/i
    )
    expect(refundService.uploadEvidence).not.toHaveBeenCalled()
  })

  it('compresses and uploads valid image calling refundService.uploadEvidence and updates drawer state', async () => {
    mockImageWidth = 800
    mockImageHeight = 600

    const updatedWithEvidence = {
      ...mockDetailRecord,
      evidence: [
        {
          evidenceId: 'evi-new-1',
          filename: 'broken_plate.jpg',
          contentType: 'image/jpeg',
          sizeBytes: 150000,
          url: 'https://storage.example.com/broken_plate.jpg',
          createdAt: new Date().toISOString(),
          scanStatus: 'clean',
        },
      ],
    } as unknown as RefundRecord

    vi.mocked(refundService.getRefundById)
      .mockResolvedValueOnce(mockDetailRecord)
      .mockResolvedValue(updatedWithEvidence)
    vi.mocked(refundService.uploadEvidence).mockResolvedValue(updatedWithEvidence)

    renderWithClient(
      <RefundDetailDrawer refundId="ref-12345" isOpen={true} onClose={vi.fn()} />
    )

    await waitFor(() => {
      expect(screen.getByTestId('upload-evidence-button')).toBeInTheDocument()
    })

    const validFile = new File(['valid-image-binary'], 'broken_plate.jpg', {
      type: 'image/jpeg',
    })
    const fileInput = screen.getByTestId('evidence-file-input')

    fireEvent.change(fileInput, { target: { files: [validFile] } })

    await waitFor(() => {
      expect(refundService.uploadEvidence).toHaveBeenCalledWith('ref-12345', expect.any(File))
    })

    await waitFor(() => {
      expect(screen.getByTestId('evidence-upload-success')).toBeInTheDocument()
      expect(screen.getByText('broken_plate.jpg')).toBeInTheDocument()
    })

    expect(screen.getByTestId('evidence-card')).toBeInTheDocument()
  })

  it('renders RFC 9457 error in evidence-upload-error banner when upload API fails', async () => {
    mockImageWidth = 800
    mockImageHeight = 600

    const uploadApiError = Object.assign(new Error('Payload Too Large'), {
      problem: {
        title: 'Payload Too Large',
        status: 413,
        detail: 'Uploaded evidence file exceeds the maximum 5MB threshold on server.',
      },
    })

    vi.mocked(refundService.getRefundById).mockResolvedValue(mockDetailRecord)
    vi.mocked(refundService.uploadEvidence).mockRejectedValue(uploadApiError)

    renderWithClient(
      <RefundDetailDrawer refundId="ref-12345" isOpen={true} onClose={vi.fn()} />
    )

    await waitFor(() => {
      expect(screen.getByTestId('upload-evidence-button')).toBeInTheDocument()
    })

    const validFile = new File(['valid-bytes'], 'shattered.png', { type: 'image/png' })
    const fileInput = screen.getByTestId('evidence-file-input')

    fireEvent.change(fileInput, { target: { files: [validFile] } })

    await waitFor(() => {
      expect(screen.getByTestId('evidence-upload-error')).toBeInTheDocument()
    })

    expect(screen.getByTestId('evidence-upload-error')).toHaveTextContent('Payload Too Large')
    expect(screen.getByTestId('evidence-upload-error')).toHaveTextContent(
      'Uploaded evidence file exceeds the maximum 5MB threshold on server.'
    )
  })
})
