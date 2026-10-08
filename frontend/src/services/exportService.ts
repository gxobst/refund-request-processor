import { buildUrl } from './apiClient'

/**
 * Resolves a download URL for bulk queue export files.
 * If the URL is already an absolute URL (starts with http:// or https://, e.g. S3 presigned URL),
 * it returns it unmodified.
 * If the URL is a relative path (starts with / or relative path),
 * it resolves it to an absolute URL via buildUrl(downloadUrl).
 */
export function resolveDownloadUrl(downloadUrl: string): string {
  if (!downloadUrl || !downloadUrl.trim()) {
    return ''
  }
  const trimmed = downloadUrl.trim()
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed
  }
  return buildUrl(trimmed)
}


/**
 * Validates a download URL response before triggering a browser download.
 * Ensures the response status is 2xx and does not have Content-Type: text/html
 * (which indicates a SPA fallback such as index.html or backend HTML error page).
 * Throws an Error with an informative message if validation fails.
 */
export async function validateDownloadUrl(url: string): Promise<Response> {
  const response = await fetch(url)
  if (!response.ok) {
    let errorDetail = ''
    try {
      const data = await response.json()
      errorDetail = data.detail || data.title || data.message || ''
    } catch {
      // ignore non-JSON error bodies
    }
    throw new Error(
      errorDetail || `Download request failed with HTTP ${response.status} (${response.statusText || 'Error'})`
    )
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase()
  if (contentType.includes('text/html')) {
    throw new Error('Export download returned invalid content type (text/html) instead of export data.')
  }

  return response
}

/**
 * Programmatically triggers a browser file download via a dynamically created <a> element.
 */
export function triggerFileDownload(resolvedUrl: string, filename: string): void {
  const link = document.createElement('a')
  link.href = resolvedUrl
  link.setAttribute('download', filename)
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
}

/**
 * Orchestrates resolving, validating, and triggering the download of an export file.
 */
export async function downloadBulkExportFile(
  downloadUrl: string,
  filename: string
): Promise<string> {
  const resolvedUrl = resolveDownloadUrl(downloadUrl)
  await validateDownloadUrl(resolvedUrl)
  triggerFileDownload(resolvedUrl, filename)
  return resolvedUrl
}
