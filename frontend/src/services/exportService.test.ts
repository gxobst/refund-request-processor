import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  resolveDownloadUrl,
  validateDownloadUrl,
  triggerFileDownload,
  downloadBulkExportFile,
} from './exportService'
import { buildUrl } from './apiClient'

describe('exportService', () => {
  describe('resolveDownloadUrl', () => {
    it('returns empty string when downloadUrl is empty or whitespace', () => {
      expect(resolveDownloadUrl('')).toBe('')
      expect(resolveDownloadUrl('   ')).toBe('')
    })

    it('returns unmodified URL when downloadUrl starts with http:// or https:// (e.g. S3 presigned URL)', () => {
      const s3Url = 'https://s3.amazonaws.com/refund-bucket/exports/job-123.csv?AWSAccessKeyId=AKIAIOSFODNN7EXAMPLE'
      expect(resolveDownloadUrl(s3Url)).toBe(s3Url)

      const httpUrl = 'http://external-storage.local/files/export.json'
      expect(resolveDownloadUrl(httpUrl)).toBe(httpUrl)
    })

    it('resolves relative URL starting with / to absolute backend URL via buildUrl', () => {
      const relativePath = '/v1/refunds/export/jobs/exp_001/download'
      const expected = buildUrl(relativePath)
      expect(resolveDownloadUrl(relativePath)).toBe(expected)
      expect(resolveDownloadUrl(relativePath)).toMatch(/^https?:\/\//)
    })

    it('resolves relative URL without leading slash to absolute backend URL via buildUrl', () => {
      const relativePath = 'v1/refunds/export/jobs/exp_002/download'
      const expected = buildUrl(relativePath)
      expect(resolveDownloadUrl(relativePath)).toBe(expected)
    })
  })

  describe('validateDownloadUrl', () => {
    let originalFetch: typeof globalThis.fetch

    beforeEach(() => {
      originalFetch = globalThis.fetch
    })

    afterEach(() => {
      globalThis.fetch = originalFetch
    })

    it('returns response when status is 200 and Content-Type is text/csv', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response('col1,col2\nval1,val2', {
          status: 200,
          headers: { 'Content-Type': 'text/csv' },
        })
      )

      const resp = await validateDownloadUrl('http://localhost:8000/download')
      expect(resp.status).toBe(200)
    })

    it('returns response when status is 200 and Content-Type is application/json', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response('[]', {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )

      const resp = await validateDownloadUrl('http://localhost:8000/download')
      expect(resp.status).toBe(200)
    })

    it('throws error when response status is non-2xx (e.g. 404)', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ detail: 'File not found' }), {
          status: 404,
          statusText: 'Not Found',
          headers: { 'Content-Type': 'application/json' },
        })
      )

      await expect(validateDownloadUrl('http://localhost:8000/download')).rejects.toThrow(
        /File not found/i
      )
    })

    it('throws error when response Content-Type is text/html (SPA fallback or error page)', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response('<!DOCTYPE html><html><body>SPA fallback</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=UTF-8' },
        })
      )

      await expect(validateDownloadUrl('http://localhost:8000/download')).rejects.toThrow(
        /invalid content type \(text\/html\)/i
      )
    })
  })

  describe('triggerFileDownload', () => {
    it('creates an anchor element, sets href and download attributes, clicks it, and removes it', () => {
      let createdLink: HTMLAnchorElement | null = null
      let clicked = false

      const originalCreateElement = document.createElement.bind(document)
      vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
        const el = originalCreateElement(tagName)
        if (tagName.toLowerCase() === 'a') {
          createdLink = el as HTMLAnchorElement
          vi.spyOn(createdLink, 'click').mockImplementation(() => {
            clicked = true
          })
        }
        return el
      })

      const appendSpy = vi.spyOn(document.body, 'appendChild')
      const removeSpy = vi.spyOn(document.body, 'removeChild')

      triggerFileDownload('http://localhost:8000/export.csv', 'refunds-export.csv')

      expect(createdLink).not.toBeNull()
      const linkEl = createdLink as unknown as HTMLAnchorElement
      expect(linkEl.href).toBe('http://localhost:8000/export.csv')
      expect(linkEl.getAttribute('download')).toBe('refunds-export.csv')
      expect(clicked).toBe(true)
      expect(appendSpy).toHaveBeenCalledWith(createdLink)
      expect(removeSpy).toHaveBeenCalledWith(createdLink)


      vi.restoreAllMocks()
    })
  })


  describe('downloadBulkExportFile', () => {
    it('resolves URL, validates it, and triggers download', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response('csv-data', {
          status: 200,
          headers: { 'Content-Type': 'text/csv' },
        })
      )
      const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

      const resolved = await downloadBulkExportFile(
        '/v1/refunds/export/jobs/exp_001/download',
        'export.csv'
      )

      expect(resolved).toMatch(/^https?:\/\//)
      expect(fetchSpy).toHaveBeenCalledWith(resolved)
      expect(clickSpy).toHaveBeenCalled()

      fetchSpy.mockRestore()
      clickSpy.mockRestore()
    })
  })
})
