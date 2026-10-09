import * as React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RefundQueueTable } from './RefundQueueTable'
import * as refundService from '@/services/refundService'
import * as exportUtils from '@/utils/exportUtils'
import type { RefundRecord } from '@/types/api'

vi.mock('@/services/refundService', () => ({
  listRefunds: vi.fn(),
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

const mockRefunds: RefundRecord[] = [
  {
    refundId: 'ref-001',
    orderId: 'ORD-1001',
    customerRequestText: 'The package arrived broken and damaged.',
    status: 'completed',
    decision: 'auto_approve',
    confidenceScore: 0.95,
    category: 'damaged',
    orderAmount: 49.99,
    createdAt: '2026-09-28T10:00:00Z',
    updatedAt: '2026-09-28T10:01:00Z',
  } as unknown as RefundRecord,
  {
    refundId: 'ref-002',
    orderId: 'ORD-1002',
    customerRequestText: 'High value electronics missing from box.',
    status: 'escalated',
    decision: 'escalate',
    confidenceScore: 0.42,
    category: 'missing_item',
    orderAmount: 450.0,
    createdAt: '2026-09-28T11:00:00Z',
    updatedAt: '2026-09-28T11:05:00Z',
  } as unknown as RefundRecord,
]

const mockPendingRefunds: RefundRecord[] = [
  {
    refundId: 'ref-003',
    orderId: 'ORD-1003',
    customerRequestText: 'Still evaluating my refund request.',
    status: 'pending',
    decision: null,
    category: 'changed_mind',
    orderAmount: 89.0,
    createdAt: '2026-09-28T12:00:00Z',
    updatedAt: '2026-09-28T12:00:10Z',
  } as unknown as RefundRecord,
]

describe('RefundQueueTable component', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders skeleton rows during query loading state', () => {
    vi.mocked(refundService.listRefunds).mockReturnValue(new Promise(() => {}))

    renderWithClient(<RefundQueueTable />)

    const skeletons = screen.getAllByTestId('skeleton-row')
    expect(skeletons.length).toBeGreaterThanOrEqual(1)
  })

  it('renders column data, badges, and warm highlight for escalated rows', async () => {
    vi.mocked(refundService.listRefunds).mockResolvedValue(mockRefunds)

    renderWithClient(<RefundQueueTable />)

    await waitFor(() => {
      expect(screen.getByText('ORD-1001')).toBeInTheDocument()
      expect(screen.getByText('ORD-1002')).toBeInTheDocument()
    })

    // Check customer request previews
    expect(
      screen.getByText(/the package arrived broken and damaged/i)
    ).toBeInTheDocument()
    expect(
      screen.getByText(/high value electronics missing from box/i)
    ).toBeInTheDocument()

    // Check categories
    expect(screen.getByText('damaged')).toBeInTheDocument()
    expect(screen.getByText('missing item')).toBeInTheDocument()

    // Check currency formatting
    expect(screen.getByText('$49.99')).toBeInTheDocument()
    expect(screen.getByText('$450.00')).toBeInTheDocument()

    // Check badges
    expect(screen.getByText('Auto Approved')).toBeInTheDocument()
    const completedElements = screen.getAllByText('Completed')
    expect(completedElements.length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('Escalated').length).toBeGreaterThanOrEqual(1)

    // Check escalated row styling (border-l-amber-400 / bg-amber-50/40)
    const rows = screen.getAllByTestId('refund-row')
    expect(rows[1]).toHaveClass('border-l-amber-400')
    expect(rows[1]).toHaveClass('bg-amber-50/40')
  })

  it('displays Live polling indicator when dataset contains pending items', async () => {
    vi.mocked(refundService.listRefunds).mockResolvedValue(mockPendingRefunds)

    renderWithClient(<RefundQueueTable />)

    await waitFor(() => {
      expect(screen.getByText('ORD-1003')).toBeInTheDocument()
    })

    const pollingIndicator = screen.getByTestId('table-polling-indicator')
    expect(pollingIndicator).toHaveTextContent(/live - polling every 3s/i)
  })

  it('displays Idle polling indicator when all dataset items are terminal', async () => {
    vi.mocked(refundService.listRefunds).mockResolvedValue(mockRefunds)

    renderWithClient(<RefundQueueTable />)

    await waitFor(() => {
      expect(screen.getByText('ORD-1001')).toBeInTheDocument()
    })

    const pollingIndicator = screen.getByTestId('table-polling-indicator')
    expect(pollingIndicator).toHaveTextContent(/idle/i)
  })

  it('filters query by status when clicking status tabs', async () => {
    vi.mocked(refundService.listRefunds).mockResolvedValue([])

    renderWithClient(<RefundQueueTable />)

    await waitFor(() => {
      expect(refundService.listRefunds).toHaveBeenCalledWith(undefined)
    })

    // Click Pending tab
    const pendingTab = screen.getByRole('tab', { name: /pending/i })
    fireEvent.click(pendingTab)

    await waitFor(() => {
      expect(refundService.listRefunds).toHaveBeenCalledWith({ status: 'pending' })
    })

    // Click Escalated tab
    const escalatedTab = screen.getByRole('tab', { name: /escalated/i })
    fireEvent.click(escalatedTab)

    await waitFor(() => {
      expect(refundService.listRefunds).toHaveBeenCalledWith({ status: 'escalated' })
    })

    // Click Awaiting Clarification tab
    const clarifyTab = screen.getByRole('tab', { name: /awaiting clarification/i })
    fireEvent.click(clarifyTab)

    await waitFor(() => {
      expect(refundService.listRefunds).toHaveBeenCalledWith({
        status: 'awaiting_clarification',
      })
    })

    // Click Completed tab
    const completedTab = screen.getByRole('tab', { name: /completed/i })
    fireEvent.click(completedTab)

    await waitFor(() => {
      expect(refundService.listRefunds).toHaveBeenCalledWith({
        status: 'completed',
      })
    })
  })

  it('renders accessible error banner with ProblemDetails and calls refetch on retry', async () => {
    const errorWithProblem = Object.assign(new Error('Backend connection failed'), {
      problem: {
        title: 'Service Unavailable',
        detail: 'Database cluster is currently experiencing failover.',
      },
    })

    vi.mocked(refundService.listRefunds).mockRejectedValueOnce(errorWithProblem)

    renderWithClient(<RefundQueueTable />)

    await waitFor(() => {
      expect(screen.getByTestId('queue-error-banner')).toBeInTheDocument()
    })

    expect(screen.getByText('Service Unavailable')).toBeInTheDocument()
    expect(
      screen.getByText('Database cluster is currently experiencing failover.')
    ).toBeInTheDocument()

    // Test retry button
    vi.mocked(refundService.listRefunds).mockResolvedValueOnce(mockRefunds)
    const retryBtn = screen.getByRole('button', { name: /retry/i })
    fireEvent.click(retryBtn)

    await waitFor(() => {
      expect(screen.getByText('ORD-1001')).toBeInTheDocument()
    })
    expect(screen.queryByTestId('queue-error-banner')).not.toBeInTheDocument()
  })

  it('invokes onSelectRefund when clicking Review / Inspect button', async () => {
    vi.mocked(refundService.listRefunds).mockResolvedValue(mockRefunds)
    const handleSelect = vi.fn()

    renderWithClient(<RefundQueueTable onSelectRefund={handleSelect} />)

    await waitFor(() => {
      expect(screen.getByText('ORD-1001')).toBeInTheDocument()
    })

    const reviewButtons = screen.getAllByRole('button', { name: /review order/i })
    fireEvent.click(reviewButtons[0])

    expect(handleSelect).toHaveBeenCalledWith('ref-001')
  })

  it('renders descriptive empty state when dataset is empty', async () => {
    vi.mocked(refundService.listRefunds).mockResolvedValue([])

    renderWithClient(<RefundQueueTable />)

    await waitFor(() => {
      expect(screen.getByTestId('empty-state')).toBeInTheDocument()
    })

    expect(
      screen.getByText(/no refund requests found in this view/i)
    ).toBeInTheDocument()
  })

  it('disables select-all checkbox when queue is loading or empty', async () => {
    // 1. Loading state
    vi.mocked(refundService.listRefunds).mockReturnValue(new Promise(() => {}))
    const { unmount } = renderWithClient(<RefundQueueTable />)

    const loadingSelectAll = screen.getByTestId('select-all-checkbox') as HTMLInputElement
    expect(loadingSelectAll).toBeDisabled()
    unmount()

    // 2. Empty state
    vi.mocked(refundService.listRefunds).mockResolvedValue([])
    renderWithClient(<RefundQueueTable />)

    await waitFor(() => {
      expect(screen.getByTestId('empty-state')).toBeInTheDocument()
    })
    const emptySelectAll = screen.getByTestId('select-all-checkbox') as HTMLInputElement
    expect(emptySelectAll).toBeDisabled()
  })

  it('toggles individual row selection and updates selected count badge and clear button', async () => {
    vi.mocked(refundService.listRefunds).mockResolvedValue(mockRefunds)

    renderWithClient(<RefundQueueTable />)

    await waitFor(() => {
      expect(screen.getByText('ORD-1001')).toBeInTheDocument()
    })

    // Initially no selection
    expect(screen.queryByTestId('selected-count-badge')).not.toBeInTheDocument()
    expect(screen.queryByTestId('clear-selection-button')).not.toBeInTheDocument()

    const row1Checkbox = screen.getByTestId('row-select-checkbox-ref-001') as HTMLInputElement
    const row2Checkbox = screen.getByTestId('row-select-checkbox-ref-002') as HTMLInputElement
    expect(row1Checkbox.checked).toBe(false)
    expect(row2Checkbox.checked).toBe(false)

    // Select row 1
    fireEvent.click(row1Checkbox)
    expect(row1Checkbox.checked).toBe(true)

    const badge = screen.getByTestId('selected-count-badge')
    expect(badge).toHaveTextContent('1 selected')
    expect(screen.getByTestId('clear-selection-button')).toBeInTheDocument()

    // Select row 2
    fireEvent.click(row2Checkbox)
    expect(row2Checkbox.checked).toBe(true)
    expect(screen.getByTestId('selected-count-badge')).toHaveTextContent('2 selected')

    // Deselect row 1
    fireEvent.click(row1Checkbox)
    expect(row1Checkbox.checked).toBe(false)
    expect(screen.getByTestId('selected-count-badge')).toHaveTextContent('1 selected')

    // Click Clear Selection button
    const clearButton = screen.getByTestId('clear-selection-button')
    fireEvent.click(clearButton)

    expect(screen.queryByTestId('selected-count-badge')).not.toBeInTheDocument()
    expect(screen.queryByTestId('clear-selection-button')).not.toBeInTheDocument()
    expect(row2Checkbox.checked).toBe(false)
  })

  it('header select-all toggles all visible rows and correctly handles indeterminate state', async () => {
    vi.mocked(refundService.listRefunds).mockResolvedValue(mockRefunds)

    renderWithClient(<RefundQueueTable />)

    await waitFor(() => {
      expect(screen.getByText('ORD-1001')).toBeInTheDocument()
    })

    const selectAllCheckbox = screen.getByTestId('select-all-checkbox') as HTMLInputElement
    const row1Checkbox = screen.getByTestId('row-select-checkbox-ref-001') as HTMLInputElement
    const row2Checkbox = screen.getByTestId('row-select-checkbox-ref-002') as HTMLInputElement

    expect(selectAllCheckbox.checked).toBe(false)
    expect(selectAllCheckbox.indeterminate).toBe(false)

    // Select 1 row: header should become indeterminate
    fireEvent.click(row1Checkbox)
    expect(selectAllCheckbox.checked).toBe(false)
    expect(selectAllCheckbox.indeterminate).toBe(true)

    // Clicking header checkbox when indeterminate selects all rows
    fireEvent.click(selectAllCheckbox)
    expect(selectAllCheckbox.checked).toBe(true)
    expect(selectAllCheckbox.indeterminate).toBe(false)
    expect(row1Checkbox.checked).toBe(true)
    expect(row2Checkbox.checked).toBe(true)
    expect(screen.getByTestId('selected-count-badge')).toHaveTextContent('2 selected')

    // Clicking header checkbox when all rows are selected deselects all rows
    fireEvent.click(selectAllCheckbox)
    expect(selectAllCheckbox.checked).toBe(false)
    expect(selectAllCheckbox.indeterminate).toBe(false)
    expect(row1Checkbox.checked).toBe(false)
    expect(row2Checkbox.checked).toBe(false)
    expect(screen.queryByTestId('selected-count-badge')).not.toBeInTheDocument()
  })

  it('isolates event propagation when clicking row selection checkbox (does not trigger onSelectRefund)', async () => {
    vi.mocked(refundService.listRefunds).mockResolvedValue(mockRefunds)
    const onSelectRefund = vi.fn()

    renderWithClient(<RefundQueueTable onSelectRefund={onSelectRefund} />)

    await waitFor(() => {
      expect(screen.getByText('ORD-1001')).toBeInTheDocument()
    })

    const rowCheckbox = screen.getByTestId('row-select-checkbox-ref-001')
    fireEvent.click(rowCheckbox)

    // Checkbox toggled, but onSelectRefund was not triggered
    expect(onSelectRefund).not.toHaveBeenCalled()
  })

  it('resets selection state when switching between status tabs', async () => {
    vi.mocked(refundService.listRefunds).mockResolvedValue(mockRefunds)

    renderWithClient(<RefundQueueTable />)

    await waitFor(() => {
      expect(screen.getByText('ORD-1001')).toBeInTheDocument()
    })

    const rowCheckbox = screen.getByTestId('row-select-checkbox-ref-001') as HTMLInputElement
    fireEvent.click(rowCheckbox)
    expect(rowCheckbox.checked).toBe(true)
    expect(screen.getByTestId('selected-count-badge')).toHaveTextContent('1 selected')

    // Switch to Completed tab
    const completedTab = screen.getByRole('tab', { name: /completed/i })
    fireEvent.click(completedTab)

    await waitFor(() => {
      expect(screen.queryByTestId('selected-count-badge')).not.toBeInTheDocument()
    })

    const selectAllCheckbox = screen.getByTestId('select-all-checkbox') as HTMLInputElement
    expect(selectAllCheckbox.checked).toBe(false)
    expect(selectAllCheckbox.indeterminate).toBe(false)
  })

  it('filters records in real-time by Order ID (case-insensitive)', async () => {
    vi.mocked(refundService.listRefunds).mockResolvedValue(mockRefunds)

    renderWithClient(<RefundQueueTable />)

    await waitFor(() => {
      expect(screen.getByText('ORD-1001')).toBeInTheDocument()
      expect(screen.getByText('ORD-1002')).toBeInTheDocument()
    })

    const searchInput = screen.getByTestId('queue-search-input')
    expect(searchInput).toHaveAttribute('placeholder', 'Search by Order ID, Refund ID, or customer text...')
    expect(searchInput).toHaveAttribute('aria-label', 'Search refund requests')

    // Type lowercase order id
    fireEvent.change(searchInput, { target: { value: 'ord-1001' } })

    expect(screen.getByText('ORD-1001')).toBeInTheDocument()
    expect(screen.queryByText('ORD-1002')).not.toBeInTheDocument()

    // Type order 1002 uppercase
    fireEvent.change(searchInput, { target: { value: 'ORD-1002' } })

    expect(screen.queryByText('ORD-1001')).not.toBeInTheDocument()
    expect(screen.getByText('ORD-1002')).toBeInTheDocument()
  })

  it('filters records in real-time by Refund ID (case-insensitive)', async () => {
    vi.mocked(refundService.listRefunds).mockResolvedValue(mockRefunds)

    renderWithClient(<RefundQueueTable />)

    await waitFor(() => {
      expect(screen.getByText('ORD-1001')).toBeInTheDocument()
      expect(screen.getByText('ORD-1002')).toBeInTheDocument()
    })

    const searchInput = screen.getByTestId('queue-search-input')

    // Search by ref-001 uppercase
    fireEvent.change(searchInput, { target: { value: 'REF-001' } })

    expect(screen.getByText('ORD-1001')).toBeInTheDocument()
    expect(screen.queryByText('ORD-1002')).not.toBeInTheDocument()

    // Search by ref-002 lowercase
    fireEvent.change(searchInput, { target: { value: 'ref-002' } })

    expect(screen.queryByText('ORD-1001')).not.toBeInTheDocument()
    expect(screen.getByText('ORD-1002')).toBeInTheDocument()
  })

  it('filters records by keywords found in customer request text', async () => {
    vi.mocked(refundService.listRefunds).mockResolvedValue(mockRefunds)

    renderWithClient(<RefundQueueTable />)

    await waitFor(() => {
      expect(screen.getByText('ORD-1001')).toBeInTheDocument()
      expect(screen.getByText('ORD-1002')).toBeInTheDocument()
    })

    const searchInput = screen.getByTestId('queue-search-input')

    // Search keyword "broken"
    fireEvent.change(searchInput, { target: { value: 'broken' } })

    expect(screen.getByText('ORD-1001')).toBeInTheDocument()
    expect(screen.queryByText('ORD-1002')).not.toBeInTheDocument()

    // Search keyword "ELECTRONICS"
    fireEvent.change(searchInput, { target: { value: 'ELECTRONICS' } })

    expect(screen.queryByText('ORD-1001')).not.toBeInTheDocument()
    expect(screen.getByText('ORD-1002')).toBeInTheDocument()
  })

  it('displays clear button when query is non-empty, and clicking it clears search and refocuses input', async () => {
    vi.mocked(refundService.listRefunds).mockResolvedValue(mockRefunds)

    renderWithClient(<RefundQueueTable />)

    await waitFor(() => {
      expect(screen.getByText('ORD-1001')).toBeInTheDocument()
    })

    const searchInput = screen.getByTestId('queue-search-input')
    expect(screen.queryByTestId('clear-search-button')).not.toBeInTheDocument()

    // Type query
    fireEvent.change(searchInput, { target: { value: 'ORD-1001' } })
    expect(screen.getByTestId('clear-search-button')).toBeInTheDocument()
    expect(screen.queryByText('ORD-1002')).not.toBeInTheDocument()

    // Click clear button
    const clearButton = screen.getByTestId('clear-search-button')
    fireEvent.click(clearButton)

    expect(searchInput).toHaveValue('')
    expect(screen.queryByTestId('clear-search-button')).not.toBeInTheDocument()
    expect(screen.getByText('ORD-1001')).toBeInTheDocument()
    expect(screen.getByText('ORD-1002')).toBeInTheDocument()
  })

  it('pressing Escape key inside search input clears query and restores filtered records', async () => {
    vi.mocked(refundService.listRefunds).mockResolvedValue(mockRefunds)

    renderWithClient(<RefundQueueTable />)

    await waitFor(() => {
      expect(screen.getByText('ORD-1001')).toBeInTheDocument()
    })

    const searchInput = screen.getByTestId('queue-search-input')
    fireEvent.change(searchInput, { target: { value: 'ORD-1001' } })
    expect(screen.queryByText('ORD-1002')).not.toBeInTheDocument()

    fireEvent.keyDown(searchInput, { key: 'Escape', code: 'Escape' })

    expect(searchInput).toHaveValue('')
    expect(screen.getByText('ORD-1001')).toBeInTheDocument()
    expect(screen.getByText('ORD-1002')).toBeInTheDocument()
  })

  it('renders dedicated search empty state when query does not match, and clear button restores list', async () => {
    vi.mocked(refundService.listRefunds).mockResolvedValue(mockRefunds)

    renderWithClient(<RefundQueueTable />)

    await waitFor(() => {
      expect(screen.getByText('ORD-1001')).toBeInTheDocument()
    })

    const searchInput = screen.getByTestId('queue-search-input')
    fireEvent.change(searchInput, { target: { value: 'nonexistent-query' } })

    expect(screen.queryByText('ORD-1001')).not.toBeInTheDocument()
    expect(screen.queryByText('ORD-1002')).not.toBeInTheDocument()

    const searchEmptyState = screen.getByTestId('search-empty-state')
    expect(searchEmptyState).toBeInTheDocument()
    expect(screen.getByText(/no refund requests match your search/i)).toBeInTheDocument()
    expect(screen.queryByTestId('empty-state')).not.toBeInTheDocument()

    // Click empty state "Clear search" button
    const clearBtn = screen.getByTestId('search-empty-clear-button')
    fireEvent.click(clearBtn)

    expect(screen.queryByTestId('search-empty-state')).not.toBeInTheDocument()
    expect(screen.getByText('ORD-1001')).toBeInTheDocument()
    expect(screen.getByText('ORD-1002')).toBeInTheDocument()
  })

  it('distinguishes between empty queue and no search matches', async () => {
    // Empty queue from server
    vi.mocked(refundService.listRefunds).mockResolvedValue([])

    renderWithClient(<RefundQueueTable />)

    await waitFor(() => {
      expect(screen.getByTestId('empty-state')).toBeInTheDocument()
    })
    expect(screen.queryByTestId('search-empty-state')).not.toBeInTheDocument()
  })

  it('updates search match counter and active tab count badge when search query is applied', async () => {
    vi.mocked(refundService.listRefunds).mockResolvedValue(mockRefunds)

    renderWithClient(<RefundQueueTable />)

    await waitFor(() => {
      expect(screen.getByText('ORD-1001')).toBeInTheDocument()
    })

    const tabBadge = screen.getByTestId('tab-count-all')
    expect(tabBadge).toHaveTextContent('2')
    expect(screen.queryByTestId('search-match-counter')).not.toBeInTheDocument()

    const searchInput = screen.getByTestId('queue-search-input')
    fireEvent.change(searchInput, { target: { value: 'ORD-1001' } })

    expect(tabBadge).toHaveTextContent('1 / 2')
    expect(screen.getByTestId('search-match-counter')).toHaveTextContent('1 of 2')
  })

  it('exports only search-filtered matching records when exporting without explicit selection', async () => {
    vi.mocked(refundService.listRefunds).mockResolvedValue(mockRefunds)
    const downloadSpy = vi.spyOn(exportUtils, 'downloadExportFile').mockImplementation(() => {})

    renderWithClient(<RefundQueueTable />)

    await waitFor(() => {
      expect(screen.getByText('ORD-1001')).toBeInTheDocument()
    })

    const searchInput = screen.getByTestId('queue-search-input')
    fireEvent.change(searchInput, { target: { value: 'ORD-1001' } })

    // Open export dropdown
    const exportButton = screen.getByTestId('export-dropdown-button')
    fireEvent.click(exportButton)

    // Click Export as CSV
    const csvButton = screen.getByTestId('export-csv-button')
    fireEvent.click(csvButton)

    expect(downloadSpy).toHaveBeenCalledTimes(1)
    const [content] = downloadSpy.mock.calls[0]
    expect(content).toContain('ORD-1001')
    expect(content).not.toContain('ORD-1002')

    downloadSpy.mockRestore()
  })
})

