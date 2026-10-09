import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { server } from '@/test/mocks/server'
import { mockRefunds } from '@/test/mocks/handlers'
import { RefundQueueTable } from '@/components/queue/RefundQueueTable'
import * as exportUtils from '@/utils/exportUtils'

function renderRefundQueueTable(initialStatus = 'all') {
  const testClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        gcTime: 0,
      },
    },
  })
  return {
    ...render(
      <QueryClientProvider client={testClient}>
        <RefundQueueTable initialStatus={initialStatus} />
      </QueryClientProvider>
    ),
    client: testClient,
  }
}

describe('Refund Queue Search Integration Tests', () => {
  let downloadSpy: any

  beforeEach(() => {
    downloadSpy = vi.spyOn(exportUtils, 'downloadExportFile').mockImplementation(() => {})
  })

  afterEach(() => {
    downloadSpy.mockRestore()
    vi.restoreAllMocks()
  })

  it('renders search bar in table toolbar with accessible input and placeholder', async () => {
    server.use(
      http.get('*/v1/refunds', () => {
        return HttpResponse.json(mockRefunds)
      })
    )

    renderRefundQueueTable()

    await screen.findByText('ORD-1001')

    const searchInput = screen.getByTestId('queue-search-input')
    expect(searchInput).toBeInTheDocument()
    expect(searchInput).toHaveAttribute('placeholder', 'Search by Order ID, Refund ID, or customer text...')
    expect(searchInput).toHaveAttribute('aria-label', 'Search refund requests')
  })

  it('real-time filters records by order ID and refund ID across active tab', async () => {
    const user = userEvent.setup()
    server.use(
      http.get('*/v1/refunds', () => {
        return HttpResponse.json(mockRefunds)
      })
    )

    renderRefundQueueTable()

    await screen.findByText('ORD-1001')
    expect(screen.getByText('ORD-1002')).toBeInTheDocument()

    const searchInput = screen.getByTestId('queue-search-input')

    // Filter by Order ID
    await user.type(searchInput, 'ord-1001')
    expect(screen.getByText('ORD-1001')).toBeInTheDocument()
    expect(screen.queryByText('ORD-1002')).not.toBeInTheDocument()

    // Clear and filter by Refund ID
    await user.clear(searchInput)
    expect(screen.getByText('ORD-1001')).toBeInTheDocument()
    expect(screen.getByText('ORD-1002')).toBeInTheDocument()

    await user.type(searchInput, 'ref-102')
    expect(screen.queryByText('ORD-1001')).not.toBeInTheDocument()
    expect(screen.getByText('ORD-1002')).toBeInTheDocument()
  })

  it('filters by customer request keywords and displays search empty state on no match', async () => {
    const user = userEvent.setup()
    server.use(
      http.get('*/v1/refunds', () => {
        return HttpResponse.json(mockRefunds)
      })
    )

    renderRefundQueueTable()

    await screen.findByText('ORD-1001')

    const searchInput = screen.getByTestId('queue-search-input')

    // Filter by customer text keyword
    await user.type(searchInput, 'shattered')
    expect(screen.getByText('ORD-1001')).toBeInTheDocument()
    expect(screen.queryByText('ORD-1002')).not.toBeInTheDocument()

    // Clear via clear button
    const clearButton = screen.getByTestId('clear-search-button')
    await user.click(clearButton)
    expect(searchInput).toHaveValue('')
    expect(screen.getByText('ORD-1001')).toBeInTheDocument()
    expect(screen.getByText('ORD-1002')).toBeInTheDocument()

    // Type query that matches nothing
    await user.type(searchInput, 'completely_unknown_search_query_123')
    expect(screen.getByTestId('search-empty-state')).toBeInTheDocument()
    expect(screen.getByText(/no refund requests match your search/i)).toBeInTheDocument()

    // Reset via empty state action button
    const emptyClearBtn = screen.getByTestId('search-empty-clear-button')
    await user.click(emptyClearBtn)
    expect(searchInput).toHaveValue('')
    expect(screen.queryByTestId('search-empty-state')).not.toBeInTheDocument()
    expect(screen.getByText('ORD-1001')).toBeInTheDocument()
  })

  it('pressing Escape clears active search query', async () => {
    const user = userEvent.setup()
    server.use(
      http.get('*/v1/refunds', () => {
        return HttpResponse.json(mockRefunds)
      })
    )

    renderRefundQueueTable()

    await screen.findByText('ORD-1001')

    const searchInput = screen.getByTestId('queue-search-input')
    await user.type(searchInput, 'ORD-1001')
    expect(screen.queryByText('ORD-1002')).not.toBeInTheDocument()

    await user.keyboard('{Escape}')
    expect(searchInput).toHaveValue('')
    expect(screen.getByText('ORD-1001')).toBeInTheDocument()
    expect(screen.getByText('ORD-1002')).toBeInTheDocument()
  })

  it('exports only filtered records when search query is applied', async () => {
    const user = userEvent.setup()
    server.use(
      http.get('*/v1/refunds', () => {
        return HttpResponse.json(mockRefunds)
      })
    )

    renderRefundQueueTable()

    await screen.findByText('ORD-1001')

    const searchInput = screen.getByTestId('queue-search-input')
    await user.type(searchInput, 'ORD-1001')

    const exportDropdownButton = screen.getByTestId('export-dropdown-button')
    await user.click(exportDropdownButton)

    const csvButton = screen.getByTestId('export-csv-button')
    await user.click(csvButton)

    expect(downloadSpy).toHaveBeenCalledTimes(1)
    const [content] = downloadSpy.mock.calls[0]
    expect(content).toContain('ORD-1001')
    expect(content).not.toContain('ORD-1002')
  })
})
