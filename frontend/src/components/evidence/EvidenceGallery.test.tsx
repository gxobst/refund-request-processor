import { describe, it, expect } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { EvidenceGallery, formatFileSize, resolveImageUrl } from './EvidenceGallery'
import { buildUrl } from '@/services/apiClient'
import type { EvidenceItem } from '@/types/api'

const mockEvidenceList: EvidenceItem[] = [
  {
    evidenceId: 'evi-1',
    filename: 'shattered_vase.jpg',
    contentType: 'image/jpeg',
    sizeBytes: 460800, // 450 KB
    url: 'https://storage.example.com/refunds/shattered_vase.jpg',
    createdAt: '2026-09-28T10:00:00Z',
  } as unknown as EvidenceItem,
  {
    evidenceId: 'evi-2',
    filename: 'box_barcode_label.png',
    contentType: 'image/png',
    sizeBytes: 2516582, // 2.4 MB
    url: 'https://storage.example.com/refunds/box_barcode_label.png',
    createdAt: '2026-09-28T10:05:00Z',
  } as unknown as EvidenceItem,
]

describe('formatFileSize helper', () => {
  it('formats various byte sizes accurately', () => {
    expect(formatFileSize(0)).toBe('0 B')
    expect(formatFileSize(null)).toBe('0 B')
    expect(formatFileSize(undefined)).toBe('0 B')
    expect(formatFileSize(512)).toBe('512 B')
    expect(formatFileSize(460800)).toBe('450.0 KB')
    expect(formatFileSize(2516582)).toBe('2.4 MB')
  })
})

describe('resolveImageUrl helper', () => {
  it('returns empty string for undefined, null, empty string, and whitespace', () => {
    expect(resolveImageUrl(undefined)).toBe('')
    expect(resolveImageUrl(null)).toBe('')
    expect(resolveImageUrl('')).toBe('')
    expect(resolveImageUrl('   ')).toBe('')
    expect(resolveImageUrl('\t\n')).toBe('')
  })

  it('preserves absolute http:// and https:// URLs intact without double-prefixing', () => {
    const s3Url = 'https://s3.amazonaws.com/bucket/claims/photo.jpg?X-Amz-Signature=abcdef123456'
    expect(resolveImageUrl(s3Url)).toBe(s3Url)

    const httpUrl = 'http://external-storage.example.com/images/damaged.png'
    expect(resolveImageUrl(httpUrl)).toBe(httpUrl)
  })

  it('preserves data: and blob: URLs intact', () => {
    const dataUri = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    expect(resolveImageUrl(dataUri)).toBe(dataUri)

    const blobUrl = 'blob:http://localhost:5173/550e8400-e29b-41d4-a716-446655440000'
    expect(resolveImageUrl(blobUrl)).toBe(blobUrl)
  })

  it('resolves relative paths starting with / using buildUrl to include backend origin', () => {
    expect(resolveImageUrl('/static/uploads/evidence.jpg')).toBe(
      buildUrl('/static/uploads/evidence.jpg')
    )
    expect(resolveImageUrl('/v1/refunds/REF-1/evidence/evi-1')).toBe(
      buildUrl('/v1/refunds/REF-1/evidence/evi-1')
    )
  })

  it('resolves relative paths not starting with / by prepending / and resolving via buildUrl', () => {
    expect(resolveImageUrl('evidence/ORD-1/photo.jpg')).toBe(
      buildUrl('/evidence/ORD-1/photo.jpg')
    )
    expect(resolveImageUrl('static/uploads/label.png')).toBe(
      buildUrl('/static/uploads/label.png')
    )
  })
})

describe('EvidenceGallery component', () => {
  it('renders empty state when evidence is empty list or null', () => {
    const { rerender } = render(<EvidenceGallery evidence={[]} />)

    expect(screen.getByTestId('evidence-empty-state')).toBeInTheDocument()
    expect(screen.getByText('No evidence attachments')).toBeInTheDocument()
    expect(
      screen.getByText(/no customer-uploaded photos or documents attached/i)
    ).toBeInTheDocument()

    rerender(<EvidenceGallery evidence={null} />)
    expect(screen.getByTestId('evidence-empty-state')).toBeInTheDocument()

    rerender(
      <EvidenceGallery
        evidence={[]}
        emptyMessage="Custom empty message for test"
      />
    )
    expect(screen.getByText('Custom empty message for test')).toBeInTheDocument()
  })

  it('renders loading skeleton when isLoading is true', () => {
    render(<EvidenceGallery isLoading={true} />)

    expect(screen.getByTestId('evidence-loading-skeleton')).toBeInTheDocument()
    const skeletonCards = screen.getAllByTestId('evidence-skeleton-card')
    expect(skeletonCards.length).toBe(3)
  })

  it('renders thumbnail cards, filenames, formatted file sizes, and MIME badges', () => {
    render(<EvidenceGallery evidence={mockEvidenceList} />)

    const cards = screen.getAllByTestId('evidence-card')
    expect(cards.length).toBe(2)

    // Filenames
    expect(screen.getByText('shattered_vase.jpg')).toBeInTheDocument()
    expect(screen.getByText('box_barcode_label.png')).toBeInTheDocument()

    // Formatted sizes
    expect(screen.getByText('450.0 KB')).toBeInTheDocument()
    expect(screen.getByText('2.4 MB')).toBeInTheDocument()

    // MIME type badges
    expect(screen.getByText('image/jpeg')).toBeInTheDocument()
    expect(screen.getByText('image/png')).toBeInTheDocument()

    // Images with proper alt
    const img1 = screen.getByAltText('shattered_vase.jpg')
    expect(img1).toHaveAttribute('src', 'https://storage.example.com/refunds/shattered_vase.jpg')
  })

  it('resolves relative URLs to backend host for thumbnails', () => {
    const relativeEvidence: EvidenceItem[] = [
      {
        evidenceId: 'evi-rel-1',
        filename: 'box_damage.jpg',
        contentType: 'image/jpeg',
        sizeBytes: 102400,
        url: '/static/uploads/box_damage.jpg',
      } as unknown as EvidenceItem,
      {
        evidenceId: 'evi-rel-2',
        filename: 'remote_photo.jpg',
        contentType: 'image/jpeg',
        sizeBytes: 204800,
        url: 'https://s3.amazonaws.com/bucket/remote_photo.jpg',
      } as unknown as EvidenceItem,
    ]

    render(<EvidenceGallery evidence={relativeEvidence} />)

    const relImg = screen.getByAltText('box_damage.jpg')
    expect(relImg).toHaveAttribute('src', buildUrl('/static/uploads/box_damage.jpg'))

    const s3Img = screen.getByAltText('remote_photo.jpg')
    expect(s3Img).toHaveAttribute('src', 'https://s3.amazonaws.com/bucket/remote_photo.jpg')
  })

  it('resolves relative storage_key when url is missing or empty', () => {
    const storageKeyEvidence: EvidenceItem[] = [
      {
        evidence_id: 'evi-storage-key',
        filename: 'label_scan.png',
        content_type: 'image/png',
        size_bytes: 85000,
        storage_key: 'evidence/ORD-999/label_scan.png',
      } as unknown as EvidenceItem,
    ]

    render(<EvidenceGallery evidence={storageKeyEvidence} />)

    const img = screen.getByAltText('label_scan.png')
    expect(img).toHaveAttribute('src', buildUrl('/evidence/ORD-999/label_scan.png'))
  })

  it('prefers thumbnailUrl / thumbnail_url for thumbnail preview while preserving full url', () => {
    const itemWithThumb: EvidenceItem[] = [
      {
        evidenceId: 'evi-thumb-1',
        filename: 'package_front.jpg',
        contentType: 'image/jpeg',
        sizeBytes: 500000,
        url: '/static/uploads/package_front_full.jpg',
        thumbnailUrl: '/static/uploads/package_front_thumb.jpg',
      } as unknown as EvidenceItem,
      {
        evidenceId: 'evi-thumb-2',
        filename: 'package_back.jpg',
        contentType: 'image/jpeg',
        sizeBytes: 500000,
        url: 'https://storage.example.com/back_full.jpg',
        thumbnail_url: 'https://storage.example.com/back_thumb.jpg',
      } as unknown as EvidenceItem,
    ]

    render(<EvidenceGallery evidence={itemWithThumb} />)

    const thumb1 = screen.getByAltText('package_front.jpg')
    expect(thumb1).toHaveAttribute('src', buildUrl('/static/uploads/package_front_thumb.jpg'))

    const thumb2 = screen.getByAltText('package_back.jpg')
    expect(thumb2).toHaveAttribute('src', 'https://storage.example.com/back_thumb.jpg')

    // Click card 1 to inspect zoom modal and open original link
    const cards = screen.getAllByTestId('evidence-card')
    fireEvent.click(cards[0])

    const modalImg = screen.getByTestId('zoom-modal-image')
    expect(modalImg).toHaveAttribute('src', buildUrl('/static/uploads/package_front_full.jpg'))

    const openLink = screen.getByTestId('open-original-link')
    expect(openLink).toHaveAttribute('href', buildUrl('/static/uploads/package_front_full.jpg'))
  })

  it('handles broken image onError and renders fallback placeholder with evidence-load-error testid', () => {
    render(<EvidenceGallery evidence={mockEvidenceList} />)

    const img = screen.getByAltText('shattered_vase.jpg')
    expect(screen.queryByTestId('evidence-load-error')).not.toBeInTheDocument()
    expect(screen.queryByTestId('image-fallback')).not.toBeInTheDocument()

    // Trigger image error
    fireEvent.error(img)

    expect(screen.getByTestId('evidence-load-error')).toBeInTheDocument()
    expect(screen.getByTestId('image-fallback')).toBeInTheDocument()
    expect(screen.getByText('Preview unavailable')).toBeInTheDocument()
  })

  it('opens zoom modal with enlarged image and external link upon thumbnail click', () => {
    render(<EvidenceGallery evidence={mockEvidenceList} />)

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    const cards = screen.getAllByTestId('evidence-card')
    fireEvent.click(cards[0])

    const dialog = screen.getByRole('dialog')
    expect(dialog).toBeInTheDocument()

    // Check modal image
    const modalImg = screen.getByTestId('zoom-modal-image')
    expect(modalImg).toBeInTheDocument()
    expect(modalImg).toHaveAttribute(
      'src',
      'https://storage.example.com/refunds/shattered_vase.jpg'
    )

    // Check external link
    const link = screen.getByTestId('open-original-link')
    expect(link).toHaveAttribute(
      'href',
      'https://storage.example.com/refunds/shattered_vase.jpg'
    )
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('opens zoom modal with resolved backend URLs for relative paths in image and open link', () => {
    const relativeEvidence: EvidenceItem[] = [
      {
        evidenceId: 'evi-zoom-rel',
        filename: 'dent_detail.jpg',
        contentType: 'image/jpeg',
        sizeBytes: 120000,
        url: '/static/uploads/dent_detail.jpg',
      } as unknown as EvidenceItem,
    ]

    render(<EvidenceGallery evidence={relativeEvidence} />)

    const card = screen.getByTestId('evidence-card')
    fireEvent.click(card)

    const modalImg = screen.getByTestId('zoom-modal-image')
    expect(modalImg).toHaveAttribute('src', buildUrl('/static/uploads/dent_detail.jpg'))

    const openLink = screen.getByTestId('open-original-link')
    expect(openLink).toHaveAttribute('href', buildUrl('/static/uploads/dent_detail.jpg'))
    expect(openLink).toHaveAttribute('target', '_blank')
    expect(openLink).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('renders modal error fallback when enlarged image fails to load', () => {
    const errorEvidence: EvidenceItem[] = [
      {
        evidenceId: 'evi-broken-modal',
        filename: 'missing.jpg',
        contentType: 'image/jpeg',
        sizeBytes: 10000,
        url: '/static/uploads/missing.jpg',
      } as unknown as EvidenceItem,
    ]

    render(<EvidenceGallery evidence={errorEvidence} />)

    const card = screen.getByTestId('evidence-card')
    fireEvent.click(card)

    const modalImg = screen.getByTestId('zoom-modal-image')
    fireEvent.error(modalImg)

    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByTestId('evidence-load-error')).toBeInTheDocument()
    expect(within(dialog).getByText('Full image preview unavailable')).toBeInTheDocument()
  })

  it('dismisses zoom modal on Escape key press or close button click', () => {
    render(<EvidenceGallery evidence={mockEvidenceList} />)

    const cards = screen.getAllByTestId('evidence-card')
    fireEvent.click(cards[1])

    expect(screen.getByRole('dialog')).toBeInTheDocument()

    // Press Escape
    fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    // Open again
    fireEvent.click(cards[1])
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    // Click Close button
    const closeBtns = screen.getAllByRole('button', { name: /close/i })
    fireEvent.click(closeBtns[0])
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('supports keyboard navigation (Enter/Space) to open thumbnail modal', () => {
    render(<EvidenceGallery evidence={mockEvidenceList} />)

    const cards = screen.getAllByTestId('evidence-card')
    fireEvent.keyDown(cards[0], { key: 'Enter', code: 'Enter' })

    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('blocks preview and prevents opening modal for quarantined infected attachments', () => {
    const infectedList: EvidenceItem[] = [
      {
        evidenceId: 'evi-infected',
        filename: 'malware.jpg',
        contentType: 'image/jpeg',
        sizeBytes: 4096,
        url: '/static/uploads/malware.jpg',
        scanStatus: 'infected',
        threatName: 'Trojan.Script.Heuristic',
      } as unknown as EvidenceItem,
    ]

    render(<EvidenceGallery evidence={infectedList} />)

    expect(screen.getByTestId('evidence-infected-blocked')).toBeInTheDocument()
    expect(screen.getByTestId('infected-evidence-warning')).toBeInTheDocument()

    const card = screen.getByTestId('evidence-card')
    fireEvent.click(card)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    fireEvent.keyDown(card, { key: 'Enter', code: 'Enter' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
