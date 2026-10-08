import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { mockRefunds, resetMockRefunds } from '@/test/mocks/handlers'
import App from '@/App'
import type { RefundRecord } from '@/types/api'

function renderApp() {
  const testClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        gcTime: 0,
      },
    },
  })
  return render(
    <QueryClientProvider client={testClient}>
      <App />
    </QueryClientProvider>
  )
}

describe('Detail Drawer Extensions Integration Tests', () => {
  afterEach(() => {
    resetMockRefunds()
  })
  it('renders EvidenceGallery with zoom preview, ClarificationHistoryViewer with chronological turns, and ToolExecutionAuditViewer with JSON disclosures', async () => {
    renderApp()

    // Wait for queue table to load
    await waitFor(() => {
      expect(screen.getByText('ORD-1003')).toBeInTheDocument()
    })

    // Inspect ORD-1003 (which contains evidence, clarification turn, and tool audits)
    const inspectBtn = screen.getByRole('button', { name: /review order ord-1003/i })
    fireEvent.click(inspectBtn)

    // Wait for drawer content to load
    await waitFor(() => {
      const dialog = screen.getByRole('dialog')
      expect(within(dialog).getByText(/Customer Request & Order Intake/i)).toBeInTheDocument()
    })

    // 1. Evidence Gallery thumbnail verification
    await waitFor(() => {
      expect(screen.getByText('shipping_bag.jpg')).toBeInTheDocument()
    })

    // 2. Clarification History verification
    await waitFor(() => {
      const timeline = screen.getByTestId('clarification-timeline-container')
      expect(
        within(timeline).getByText(/Please upload a photo of the exterior shipping box and packing slip\./i)
      ).toBeInTheDocument()
      expect(screen.getByText(/Awaiting customer response/i)).toBeInTheDocument()
    })

    // 3. Tool Execution Audit verification
    await waitFor(() => {
      expect(screen.getByText(/query_carrier_tracking/i)).toBeInTheDocument()
      expect(screen.getByText(/query_payment_transaction/i)).toBeInTheDocument()
    })

    // Expand Input Arguments disclosure on tool call
    const toggleInputBtn = screen.getAllByTestId('toggle-inputs-button')[0]
    fireEvent.click(toggleInputBtn)

    await waitFor(() => {
      const inputsContent = screen.getByTestId('inputs-content')
      expect(inputsContent).toHaveTextContent(/ORD-1003/i)
    })

    // 4. Click Evidence Gallery thumbnail to open zoom preview modal
    const zoomCard = screen.getByRole('button', { name: /view evidence shipping_bag\.jpg/i })
    expect(zoomCard).toBeInTheDocument()
    fireEvent.click(zoomCard)

    // Zoom preview modal opens
    await waitFor(() => {
      expect(screen.getByTestId('zoom-modal-image')).toBeInTheDocument()
    })
  })

  it('renders clarification history and tool audit cards when refund record has pure snake_case clarification_history and tool_calls', async () => {
    const snakeRecord = {
      refund_id: 'ref-snake-999',
      refundId: 'ref-snake-999',
      order_id: 'ORD-9999',
      orderId: 'ORD-9999',
      customer_request_text: 'Missing components from hardware kit.',
      customerRequestText: 'Missing components from hardware kit.',
      status: 'awaiting_clarification',
      decision: 'escalate',
      confidence_score: 0.8,
      confidenceScore: 0.8,
      category: 'missing_item',
      reasoning: 'Missing hardware components require confirmation.',
      clarification_count: 1,
      clarificationCount: 1,
      clarification_prompt: 'Please confirm which bolt sizes are missing.',
      clarificationPrompt: 'Please confirm which bolt sizes are missing.',
      clarification_history: [
        {
          turn_number: 1,
          question_prompt: 'Please confirm which bolt sizes are missing.',
          response_evidence: 'Customer says M6x20 bolts are missing from bag.',
          responded_at: '2026-09-28T16:00:00Z',
        },
      ],
      tool_calls: [
        {
          tool_name: 'query_carrier_tracking',
          tool_input: { tracking_number: 'TRK-SNAKE-999' },
          output_data: { delivery_status: 'delivered' },
          execution_time_ms: 620,
          executed_at: '2026-09-28T16:05:00Z',
        },
      ],
      created_at: '2026-09-28T15:50:00Z',
      createdAt: '2026-09-28T15:50:00Z',
      updated_at: '2026-09-28T16:05:00Z',
      updatedAt: '2026-09-28T16:05:00Z',
    }

    mockRefunds.unshift(snakeRecord as unknown as RefundRecord)

    renderApp()

    // Wait for queue table to load
    await waitFor(() => {
      expect(screen.getByText('ORD-9999')).toBeInTheDocument()
    })

    // Click inspect button for ORD-9999
    const inspectBtn = screen.getByRole('button', { name: /review order ord-9999/i })
    fireEvent.click(inspectBtn)

    // Wait for drawer content to load
    await waitFor(() => {
      const dialog = screen.getByRole('dialog')
      expect(within(dialog).getByText(/Customer Request & Order Intake/i)).toBeInTheDocument()
    })

    // Verify ClarificationHistoryViewer renders populated timeline and not empty state
    await waitFor(() => {
      expect(screen.queryByTestId('clarification-empty-state')).not.toBeInTheDocument()
      const timeline = screen.getByTestId('clarification-timeline-container')
      expect(within(timeline).getByText('Please confirm which bolt sizes are missing.')).toBeInTheDocument()
      expect(within(timeline).getByText('Customer says M6x20 bolts are missing from bag.')).toBeInTheDocument()
    })

    // Verify ToolExecutionAuditViewer renders populated audit list and not empty state
    await waitFor(() => {
      expect(screen.queryByTestId('tool-audit-empty-state')).not.toBeInTheDocument()
      expect(screen.getByTestId('tool-audit-list-container')).toBeInTheDocument()
      expect(screen.getByText('query_carrier_tracking')).toBeInTheDocument()
      expect(screen.getByText('620ms')).toBeInTheDocument()
    })
  })
})
