import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { server } from '@/test/mocks/server'
import { mockRefunds, resetMockRefunds } from '@/test/mocks/handlers'
import App from '@/App'
import type { ProblemDetails } from '@/types/api'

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

describe('Evidence Upload Integration Tests', () => {
  const originalCreateObjectURL = window.URL?.createObjectURL
  const originalRevokeObjectURL = window.URL?.revokeObjectURL
  const originalImage = window.Image
  const originalGetContext = HTMLCanvasElement.prototype.getContext
  const originalToBlob = HTMLCanvasElement.prototype.toBlob

  let mockWidth = 800
  let mockHeight = 600

  class MockImage {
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
        this.naturalWidth = mockWidth
        this.naturalHeight = mockHeight
        this.width = mockWidth
        this.height = mockHeight
        this.onload?.()
      })
    }

    get src() {
      return this._src
    }
  }

  beforeEach(() => {
    mockWidth = 800
    mockHeight = 600

    window.URL.createObjectURL = vi
      .fn()
      .mockReturnValue('blob:http://localhost/mock-blob-uuid') as unknown as typeof window.URL.createObjectURL
    window.URL.revokeObjectURL = vi.fn() as unknown as typeof window.URL.revokeObjectURL
    // @ts-expect-error Mocking Image
    window.Image = MockImage

    HTMLCanvasElement.prototype.getContext = vi.fn().mockImplementation(function () {
      return {
        drawImage: vi.fn(),
      }
    })

    HTMLCanvasElement.prototype.toBlob = vi.fn().mockImplementation(function (
      cb: (blob: Blob | null) => void
    ) {
      const compressedBlob = new Blob(['compressed-image-data'], { type: 'image/jpeg' })
      cb(compressedBlob)
    })

    server.use(
      http.post('*/v1/refunds/:refundId/evidence', async ({ params, request }) => {
        try {
          const { refundId } = params
          const record = mockRefunds.find((r) => r.refundId === refundId)

          if (!record) {
            const error: ProblemDetails = {
              type: 'https://api.refund-processor.local/problems/not-found',
              title: 'Refund Not Found',
              status: 404,
              detail: `No refund record found with identifier ${refundId}.`,
            }
            return HttpResponse.json(error, { status: 404 })
          }

          let filename = 'uploaded_proof.png'
          let contentType = 'image/png'
          let sizeBytes = 102400

          try {
            const formData = await request.formData()
            const file = formData.get('file') as File | null
            if (file) {
              filename = file.name || filename
              contentType = file.type || contentType
              sizeBytes = file.size || sizeBytes
            }
          } catch {
            // In Node/jsdom, request.formData can fail if undici doesn't get browser multipart boundary
          }

          const newEvidence = {
            evidenceId: `evi_${Date.now()}`,
            storageKey: `evidence/${filename}`,
            filename,
            contentType,
            sizeBytes,
            url: `https://example.com/uploads/${filename}`,
            createdAt: new Date().toISOString(),
            scanStatus: 'clean' as const,
          }

          if (!record.evidence) record.evidence = []
          record.evidence.push(newEvidence)
          if (record.status === 'awaiting_clarification') {
            record.status = 'pending'
          }
          record.updatedAt = new Date().toISOString()

          return HttpResponse.json(record, { status: 201 })
        } catch (handlerErr) {
          console.error('CRITICAL HANDLER ERROR:', handlerErr)
          return HttpResponse.json({ error: String(handlerErr) }, { status: 500 })
        }
      })
    )
  })

  afterEach(() => {
    resetMockRefunds()
    if (originalCreateObjectURL) window.URL.createObjectURL = originalCreateObjectURL
    if (originalRevokeObjectURL) window.URL.revokeObjectURL = originalRevokeObjectURL
    if (originalImage) window.Image = originalImage
    HTMLCanvasElement.prototype.getContext = originalGetContext
    HTMLCanvasElement.prototype.toBlob = originalToBlob
  })

  it('performs end-to-end evidence upload from drawer, handles multipart POST, and renders new card in EvidenceGallery', async () => {
    renderApp()

    // 1. Wait for queue table to load
    await waitFor(() => {
      expect(screen.getByText('ORD-1002')).toBeInTheDocument()
    })

    // 2. Open drawer for ORD-1002 (which initially has empty evidence)
    const inspectBtn = screen.getByRole('button', { name: /review order ord-1002/i })
    fireEvent.click(inspectBtn)

    await waitFor(() => {
      expect(screen.getByTestId('section-evidence')).toBeInTheDocument()
    })

    // Verify empty state is displayed initially
    expect(screen.getByTestId('evidence-empty-state')).toBeInTheDocument()

    // 3. Upload evidence button is visible and accessible
    const uploadBtn = screen.getByTestId('upload-evidence-button')
    expect(uploadBtn).toBeInTheDocument()
    expect(uploadBtn).toHaveTextContent(/upload evidence/i)

    // 4. Select valid image file
    const validImageFile = new File(['image-payload-bytes'], 'replacement_proof.png', {
      type: 'image/png',
    })
    const fileInput = screen.getByTestId('evidence-file-input')
    fireEvent.change(fileInput, { target: { files: [validImageFile] } })

    // 5. Verify successful upload banner and evidence card appears in gallery
    await waitFor(() => {
      expect(screen.getByTestId('evidence-upload-success')).toBeInTheDocument()
    })

    await waitFor(() => {
      expect(screen.getByTestId('evidence-card')).toBeInTheDocument()
    })
  })

  it('displays RFC 9457 problem detail error banner when backend rejects upload with HTTP 413 Payload Too Large', async () => {
    server.use(
      http.post('*/v1/refunds/:refundId/evidence', async () => {
        const error: ProblemDetails = {
          type: 'urn:problem:payload-too-large',
          title: 'Payload Too Large',
          status: 413,
          detail: 'Evidence attachment exceeds the 5MB maximum upload limit.',
          instance: '/v1/refunds/ref_c2f689e41b9d/evidence',
        }
        return HttpResponse.json(error, {
          status: 413,
          headers: { 'Content-Type': 'application/problem+json' },
        })
      })
    )

    renderApp()

    await waitFor(() => {
      expect(screen.getByText('ORD-1002')).toBeInTheDocument()
    })

    const inspectBtn = screen.getByRole('button', { name: /review order ord-1002/i })
    fireEvent.click(inspectBtn)

    await waitFor(() => {
      expect(screen.getByTestId('upload-evidence-button')).toBeInTheDocument()
    })

    const fileInput = screen.getByTestId('evidence-file-input')
    const validFile = new File(['image-binary'], 'large_photo.jpg', { type: 'image/jpeg' })
    fireEvent.change(fileInput, { target: { files: [validFile] } })

    await waitFor(() => {
      expect(screen.getByTestId('evidence-upload-error')).toBeInTheDocument()
    })

    const errorAlert = screen.getByTestId('evidence-upload-error')
    expect(within(errorAlert).getByText('Payload Too Large')).toBeInTheDocument()
    expect(
      within(errorAlert).getByText('Evidence attachment exceeds the 5MB maximum upload limit.')
    ).toBeInTheDocument()
  })

  it('blocks upload and displays evidence-dimension-error banner when image resolution is below 50x50', async () => {
    mockWidth = 40
    mockHeight = 40

    renderApp()

    await waitFor(() => {
      expect(screen.getByText('ORD-1002')).toBeInTheDocument()
    })

    const inspectBtn = screen.getByRole('button', { name: /review order ord-1002/i })
    fireEvent.click(inspectBtn)

    await waitFor(() => {
      expect(screen.getByTestId('upload-evidence-button')).toBeInTheDocument()
    })

    const fileInput = screen.getByTestId('evidence-file-input')
    const tinyFile = new File(['tiny-image'], 'tiny.png', { type: 'image/png' })
    fireEvent.change(fileInput, { target: { files: [tinyFile] } })

    await waitFor(() => {
      expect(screen.getByTestId('evidence-dimension-error')).toBeInTheDocument()
    })

    expect(screen.getByTestId('evidence-dimension-error')).toHaveTextContent(
      /below minimum required resolution of 50x50 pixels/i
    )
  })

  it('triggers workflow resumption and updates status badge when evidence is uploaded for awaiting_clarification refund', async () => {
    renderApp()

    await waitFor(() => {
      expect(screen.getByText('ORD-1003')).toBeInTheDocument()
    })

    // Inspect ORD-1003
    const inspectBtn = screen.getByRole('button', { name: /review order ord-1003/i })
    fireEvent.click(inspectBtn)

    await waitFor(() => {
      const dialog = screen.getByRole('dialog')
      expect(within(dialog).getByText(/Customer Request & Order Intake/i)).toBeInTheDocument()
    })

    // Initial status is awaiting_clarification
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('Awaiting Clarification')).toBeInTheDocument()

    // Upload an additional evidence photo
    const fileInput = screen.getByTestId('evidence-file-input')
    const proofFile = new File(['box-photo'], 'exterior_box.jpg', { type: 'image/jpeg' })
    fireEvent.change(fileInput, { target: { files: [proofFile] } })

    // Verify upload success and new card rendered
    await waitFor(() => {
      expect(screen.getByTestId('evidence-upload-success')).toBeInTheDocument()
    })

    await waitFor(() => {
      const cards = screen.getAllByTestId('evidence-card')
      expect(cards.length).toBeGreaterThanOrEqual(2)
    })

    // Verify status badge updated to Pending due to workflow resumption
    await waitFor(() => {
      const dlg = screen.getByRole('dialog')
      expect(within(dlg).getByText('Pending')).toBeInTheDocument()
    })
  })
})
