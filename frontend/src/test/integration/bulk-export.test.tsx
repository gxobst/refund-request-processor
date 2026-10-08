import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { server } from '@/test/mocks/server'
import { mockRefunds } from '@/test/mocks/handlers'
import { RefundQueueTable } from '@/components/queue/RefundQueueTable'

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

describe('Bulk Export Queue Integration Tests', () => {
  let clickSpy: any
  let lastAnchor: HTMLAnchorElement | null = null

  beforeEach(() => {
    lastAnchor = null
    clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      lastAnchor = this
    })
  })

  afterEach(() => {
    clickSpy.mockRestore()
    vi.restoreAllMocks()
  })

  it('renders the bulk export trigger button in table toolbar', async () => {
    server.use(
      http.get('*/v1/refunds', () => {
        return HttpResponse.json(mockRefunds)
      })
    )

    renderRefundQueueTable()

    // Wait for queue records to load
    await screen.findByText('ORD-1001')

    const bulkButton = screen.getByTestId('bulk-export-button')
    expect(bulkButton).toBeInTheDocument()
    expect(bulkButton).toHaveTextContent(/Bulk Export/i)
    expect(bulkButton).not.toBeDisabled()
  })

  it('clicking bulk export dispatches createBulkExportJob, shows progress indicator, polls until completed, resolves relative URL to absolute backend host, and triggers file download', async () => {
    let pollCount = 0

    server.use(
      http.get('*/v1/refunds', () => {
        return HttpResponse.json(mockRefunds)
      }),
      http.post('*/v1/refunds/export/jobs', async ({ request }) => {
        const body = (await request.json()) as { format: string; status?: string }
        return HttpResponse.json(
          {
            job_id: 'exp_test_001',
            status: 'pending',
            format: body.format || 'csv',
            created_at: new Date().toISOString(),
            expires_at: new Date(Date.now() + 3600000).toISOString(),
            download_url: null,
            record_count: null,
            error: null,
          },
          { status: 202 }
        )
      }),
      http.get('*/v1/refunds/export/jobs/exp_test_001', () => {
        pollCount++
        if (pollCount === 1) {
          return HttpResponse.json({
            job_id: 'exp_test_001',
            status: 'processing',
            format: 'csv',
            created_at: new Date().toISOString(),
            download_url: null,
            record_count: null,
            error: null,
          })
        }
        return HttpResponse.json({
          job_id: 'exp_test_001',
          status: 'completed',
          format: 'csv',
          created_at: new Date().toISOString(),
          completed_at: new Date().toISOString(),
          download_url: '/v1/refunds/export/jobs/exp_test_001/download',
          record_count: 5,
          error: null,
        })
      }),
      http.get('*/v1/refunds/export/jobs/exp_test_001/download', () => {
        return new HttpResponse('refund_id,order_id\nREF-001,ORD-1001\n', {
          status: 200,
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
          },
        })
      })
    )

    renderRefundQueueTable()

    await screen.findByText('ORD-1001')

    const bulkButton = screen.getByTestId('bulk-export-button')
    fireEvent.click(bulkButton)

    // Progress indicator should appear
    const statusIndicator = await screen.findByTestId('bulk-export-status')
    expect(statusIndicator).toBeInTheDocument()
    expect(statusIndicator).toHaveTextContent(/Exporting refund requests in background/i)

    // Wait until completed
    await waitFor(() => {
      expect(screen.getByTestId('bulk-export-status')).toHaveTextContent(/Export completed! Download started./i)
    })

    // Verify browser file download trigger was called with resolved absolute backend host URL
    expect(clickSpy).toHaveBeenCalled()
    expect(lastAnchor).not.toBeNull()
    expect(lastAnchor?.href).toMatch(/^http:\/\/(127\.0\.0\.1|localhost):8000\/v1\/refunds\/export\/jobs\/exp_test_001\/download/)
    expect(lastAnchor?.getAttribute('download')).toMatch(/\.csv$/)
  })

  it('preserves absolute S3 presigned URLs without prepending backend host', async () => {
    const s3DownloadUrl = 'https://my-bucket.s3.amazonaws.com/exports/bulk-s3-100.csv?AWSAccessKeyId=AKIAIOSFODNN7EXAMPLE&Signature=testSig123'

    server.use(
      http.get('*/v1/refunds', () => {
        return HttpResponse.json(mockRefunds)
      }),
      http.post('*/v1/refunds/export/jobs', () => {
        return HttpResponse.json(
          {
            job_id: 'exp_s3_001',
            status: 'pending',
            format: 'csv',
            created_at: new Date().toISOString(),
            expires_at: new Date(Date.now() + 3600000).toISOString(),
            download_url: null,
            record_count: null,
            error: null,
          },
          { status: 202 }
        )
      }),
      http.get('*/v1/refunds/export/jobs/exp_s3_001', () => {
        return HttpResponse.json({
          job_id: 'exp_s3_001',
          status: 'completed',
          format: 'csv',
          created_at: new Date().toISOString(),
          completed_at: new Date().toISOString(),
          download_url: s3DownloadUrl,
          record_count: 10,
          error: null,
        })
      }),
      http.get('https://my-bucket.s3.amazonaws.com/exports/bulk-s3-100.csv', () => {
        return new HttpResponse('refund_id,status\nREF-1,pending\n', {
          status: 200,
          headers: {
            'Content-Type': 'text/csv',
          },
        })
      })
    )

    renderRefundQueueTable()

    await screen.findByText('ORD-1001')

    const bulkButton = screen.getByTestId('bulk-export-button')
    fireEvent.click(bulkButton)

    await waitFor(() => {
      expect(screen.getByTestId('bulk-export-status')).toHaveTextContent(/Export completed! Download started./i)
    })

    expect(clickSpy).toHaveBeenCalled()
    expect(lastAnchor?.href).toBe(s3DownloadUrl)
    expect(lastAnchor?.getAttribute('download')).toMatch(/\.csv$/)
  })

  it('aborts download and displays error banner when download URL returns text/html fallback instead of data', async () => {
    server.use(
      http.get('*/v1/refunds', () => {
        return HttpResponse.json(mockRefunds)
      }),
      http.post('*/v1/refunds/export/jobs', () => {
        return HttpResponse.json(
          {
            job_id: 'exp_html_001',
            status: 'completed',
            format: 'csv',
            created_at: new Date().toISOString(),
            expires_at: new Date(Date.now() + 3600000).toISOString(),
            download_url: '/v1/refunds/export/jobs/exp_html_001/download',
            record_count: 5,
            error: null,
          },
          { status: 202 }
        )
      }),
      http.get('*/v1/refunds/export/jobs/exp_html_001', () => {
        return HttpResponse.json({
          job_id: 'exp_html_001',
          status: 'completed',
          format: 'csv',
          created_at: new Date().toISOString(),
          completed_at: new Date().toISOString(),
          download_url: '/v1/refunds/export/jobs/exp_html_001/download',
          record_count: 5,
          error: null,
        })
      }),
      // Simulated SPA fallback on Vite dev server or HTML error page
      http.get('*/v1/refunds/export/jobs/exp_html_001/download', () => {
        return new HttpResponse('<!DOCTYPE html><html><body>Vite SPA fallback</body></html>', {
          status: 200,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
          },
        })
      })
    )

    renderRefundQueueTable()

    await screen.findByText('ORD-1001')

    const bulkButton = screen.getByTestId('bulk-export-button')
    fireEvent.click(bulkButton)

    const statusIndicator = await screen.findByTestId('bulk-export-status')
    await waitFor(() => {
      expect(statusIndicator).toHaveTextContent(/invalid content type \(text\/html\)/i)
    })

    // Programmatic click must NOT have been triggered
    expect(clickSpy).not.toHaveBeenCalled()
    // Table should still be interactive and records visible
    expect(screen.getByText('ORD-1001')).toBeInTheDocument()
  })

  it('aborts download and displays error banner when download URL returns HTTP 404 or 500 error', async () => {
    server.use(
      http.get('*/v1/refunds', () => {
        return HttpResponse.json(mockRefunds)
      }),
      http.post('*/v1/refunds/export/jobs', () => {
        return HttpResponse.json(
          {
            job_id: 'exp_404_001',
            status: 'completed',
            format: 'csv',
            created_at: new Date().toISOString(),
            expires_at: new Date(Date.now() + 3600000).toISOString(),
            download_url: '/v1/refunds/export/jobs/exp_404_001/download',
            record_count: 5,
            error: null,
          },
          { status: 202 }
        )
      }),
      http.get('*/v1/refunds/export/jobs/exp_404_001', () => {
        return HttpResponse.json({
          job_id: 'exp_404_001',
          status: 'completed',
          format: 'csv',
          created_at: new Date().toISOString(),
          completed_at: new Date().toISOString(),
          download_url: '/v1/refunds/export/jobs/exp_404_001/download',
          record_count: 5,
          error: null,
        })
      }),
      http.get('*/v1/refunds/export/jobs/exp_404_001/download', () => {
        return HttpResponse.json(
          {
            type: 'urn:problem:not-found',
            title: 'Not Found',
            status: 404,
            detail: 'Export file for job exp_404_001 has expired or does not exist.',
          },
          { status: 404 }
        )
      })
    )

    renderRefundQueueTable()

    await screen.findByText('ORD-1001')

    const bulkButton = screen.getByTestId('bulk-export-button')
    fireEvent.click(bulkButton)

    const statusIndicator = await screen.findByTestId('bulk-export-status')
    await waitFor(() => {
      expect(statusIndicator).toHaveTextContent(/Export file for job exp_404_001 has expired/i)
    })

    expect(clickSpy).not.toHaveBeenCalled()
  })

  it('initiates JSON bulk export and triggers browser download with .json filename', async () => {
    server.use(
      http.get('*/v1/refunds', () => {
        return HttpResponse.json(mockRefunds)
      }),
      http.post('*/v1/refunds/export/jobs', async ({ request }) => {
        const body = (await request.json()) as { format: string }
        expect(body.format).toBe('json')
        return HttpResponse.json(
          {
            job_id: 'exp_json_001',
            status: 'completed',
            format: 'json',
            created_at: new Date().toISOString(),
            expires_at: new Date(Date.now() + 3600000).toISOString(),
            download_url: '/v1/refunds/export/jobs/exp_json_001/download',
            record_count: 3,
            error: null,
          },
          { status: 202 }
        )
      }),
      http.get('*/v1/refunds/export/jobs/exp_json_001', () => {
        return HttpResponse.json({
          job_id: 'exp_json_001',
          status: 'completed',
          format: 'json',
          created_at: new Date().toISOString(),
          completed_at: new Date().toISOString(),
          download_url: '/v1/refunds/export/jobs/exp_json_001/download',
          record_count: 3,
          error: null,
        })
      }),
      http.get('*/v1/refunds/export/jobs/exp_json_001/download', () => {
        return new HttpResponse('[{"refund_id":"REF-1"}]', {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
          },
        })
      })
    )

    renderRefundQueueTable()

    await screen.findByText('ORD-1001')

    // Open export dropdown and click JSON bulk export
    const dropdownButton = screen.getByTestId('export-dropdown-button')
    fireEvent.click(dropdownButton)

    const jsonBulkButton = screen.getByTestId('menu-bulk-export-json-button')
    fireEvent.click(jsonBulkButton)

    await waitFor(() => {
      expect(screen.getByTestId('bulk-export-status')).toHaveTextContent(/Export completed! Download started./i)
    })

    expect(clickSpy).toHaveBeenCalled()
    expect(lastAnchor?.href).toMatch(/^http:\/\/(127\.0\.0\.1|localhost):8000\/v1\/refunds\/export\/jobs\/exp_json_001\/download/)
    expect(lastAnchor?.getAttribute('download')).toMatch(/\.json$/)
  })

  it('displays error status banner when export job fails without crashing queue table', async () => {
    server.use(
      http.get('*/v1/refunds', () => {
        return HttpResponse.json(mockRefunds)
      }),
      http.post('*/v1/refunds/export/jobs', () => {
        return HttpResponse.json(
          {
            job_id: 'exp_fail_002',
            status: 'pending',
            format: 'csv',
            created_at: new Date().toISOString(),
            download_url: null,
            record_count: null,
            error: null,
          },
          { status: 202 }
        )
      }),
      http.get('*/v1/refunds/export/jobs/exp_fail_002', () => {
        return HttpResponse.json({
          job_id: 'exp_fail_002',
          status: 'failed',
          format: 'csv',
          created_at: new Date().toISOString(),
          completed_at: new Date().toISOString(),
          download_url: null,
          record_count: null,
          error: 'Backend export worker out of memory',
        })
      })
    )

    renderRefundQueueTable()

    await screen.findByText('ORD-1001')

    const bulkButton = screen.getByTestId('bulk-export-button')
    fireEvent.click(bulkButton)

    // Verify error banner is displayed
    const statusIndicator = await screen.findByTestId('bulk-export-status')
    await waitFor(() => {
      expect(statusIndicator).toHaveTextContent(/Backend export worker out of memory/i)
    })

    // Verify queue table still displays data and did not crash
    expect(screen.getByText('ORD-1001')).toBeInTheDocument()
  })

  it('displays error banner if job creation request fails with network error', async () => {
    server.use(
      http.get('*/v1/refunds', () => {
        return HttpResponse.json(mockRefunds)
      }),
      http.post('*/v1/refunds/export/jobs', () => {
        return HttpResponse.json(
          {
            type: 'urn:problem:bad-request',
            title: 'Bad Request',
            status: 400,
            detail: 'start_date cannot be after end_date.',
          },
          { status: 400 }
        )
      })
    )

    renderRefundQueueTable()

    await screen.findByText('ORD-1001')

    const bulkButton = screen.getByTestId('bulk-export-button')
    fireEvent.click(bulkButton)

    const statusIndicator = await screen.findByTestId('bulk-export-status')
    await waitFor(() => {
      expect(statusIndicator).toHaveTextContent(/Export failed:/i)
    })
  })
})
