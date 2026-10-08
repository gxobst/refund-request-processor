// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, beforeAll, afterAll } from 'vitest'
import http from 'http'
import type { AddressInfo } from 'net'
import { createServer } from 'vite'
import viteConfig, { getBackendTarget, createProxyConfig } from '../../../vite.config'
import { server as mswServer } from '../mocks/server'

describe('Vite proxy configuration unit tests', () => {
  const originalEnv = process.env

  beforeEach(() => {
    process.env = { ...originalEnv }
    delete process.env.VITE_BACKEND_URL
    delete process.env.BACKEND_URL
  })

  afterEach(() => {
    process.env = originalEnv
  })

  describe('getBackendTarget resolution', () => {
    it('defaults to http://127.0.0.1:8000 when no environment variable is set', () => {
      expect(getBackendTarget()).toBe('http://127.0.0.1:8000')
    })

    it('respects BACKEND_URL when VITE_BACKEND_URL is not provided', () => {
      process.env.BACKEND_URL = 'http://backend.internal:8000'
      expect(getBackendTarget()).toBe('http://backend.internal:8000')
    })

    it('respects VITE_BACKEND_URL when provided', () => {
      process.env.VITE_BACKEND_URL = 'http://custom-host:9000'
      expect(getBackendTarget()).toBe('http://custom-host:9000')
    })

    it('prioritizes VITE_BACKEND_URL over BACKEND_URL when both are set', () => {
      process.env.VITE_BACKEND_URL = 'http://vite-priority:8000'
      process.env.BACKEND_URL = 'http://fallback:8000'
      expect(getBackendTarget()).toBe('http://vite-priority:8000')
    })
  })

  describe('createProxyConfig', () => {
    it('generates proxy rules with default target for all required backend routes', () => {
      const proxy = createProxyConfig()
      const requiredRoutes = ['^/v1', '^/static', '^/health', '^/docs', '^/openapi.json'] as const

      for (const route of requiredRoutes) {
        expect(proxy).toHaveProperty(route)
        expect(proxy[route]).toEqual({
          target: 'http://127.0.0.1:8000',
          changeOrigin: true,
          secure: false,
        })
      }
    })

    it('applies custom target to all routes when specified', () => {
      const customTarget = 'http://custom-api:8080'
      const proxy = createProxyConfig(customTarget)

      expect(proxy['^/v1'].target).toBe(customTarget)
      expect(proxy['^/static'].target).toBe(customTarget)
      expect(proxy['^/health'].target).toBe(customTarget)
      expect(proxy['^/docs'].target).toBe(customTarget)
      expect(proxy['^/openapi.json'].target).toBe(customTarget)
    })
  })

  describe('Exported Vite configuration', () => {
    it('defines server host 127.0.0.1 and port 5173', () => {
      expect(viteConfig.server?.host).toBe('127.0.0.1')
      expect(viteConfig.server?.port).toBe(5173)
    })

    it('contains proxy definitions with target port 8000 and changeOrigin true', () => {
      const proxy = viteConfig.server?.proxy as Record<string, { target: string; changeOrigin: boolean; secure: boolean }>
      expect(proxy).toBeDefined()

      const routes = ['^/v1', '^/static', '^/health', '^/docs', '^/openapi.json']
      for (const route of routes) {
        expect(proxy[route]).toBeDefined()
        expect(proxy[route].changeOrigin).toBe(true)
        expect(proxy[route].secure).toBe(false)
        expect(proxy[route].target).toContain(':8000')
      }
    })
  })

  describe('Proxy route regex matching', () => {
    const proxy = createProxyConfig()
    const regexes = Object.keys(proxy).map((key) => new RegExp(key))

    it('matches backend API, static, health, docs, and schema paths', () => {
      const backendPaths = [
        '/v1/health',
        '/v1/refunds',
        '/v1/refunds/REF-001',
        '/v1/refunds/REF-001/evidence',
        '/static/uploads/evidence.jpg',
        '/static/css/theme.css',
        '/health',
        '/docs',
        '/openapi.json',
      ]

      for (const path of backendPaths) {
        const matches = regexes.some((regex) => regex.test(path))
        expect(matches, `Expected ${path} to match a proxy rule`).toBe(true)
      }
    })

    it('does not match frontend client-side SPA routes', () => {
      const spaRoutes = [
        '/',
        '/queue',
        '/analytics',
        '/analytics/trends',
        '/settings',
        '/refunds/new',
      ]

      for (const route of spaRoutes) {
        const matches = regexes.some((regex) => regex.test(route))
        expect(matches, `Expected ${route} NOT to match any proxy rule`).toBe(false)
      }
    })
  })
})

describe('Vite dev server proxy live integration smoke tests', () => {
  let mockBackendServer: http.Server
  let backendPort: number
  let viteDevServer: any
  let vitePort: number

  beforeAll(async () => {
    // Close MSW mock server so requests to Vite dev server are not intercepted by MSW
    mswServer.close()

    // 1. Start mock backend HTTP server on an ephemeral port
    mockBackendServer = http.createServer((req, res) => {
      const url = req.url || ''

      if (url === '/v1/health' || url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ status: 'healthy' }))
        return
      }

      if (url === '/v1/refunds') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ items: [{ id: 'ref-1', order_id: 'ord-1' }] }))
        return
      }

      if (url.startsWith('/static/')) {
        res.writeHead(200, { 'Content-Type': 'image/png' })
        res.end('mock-image-bytes')
        return
      }

      if (url === '/docs') {
        res.writeHead(200, { 'Content-Type': 'text/html' })
        res.end('<html><head><title>FastAPI Docs</title></head><body>Docs</body></html>')
        return
      }

      if (url === '/openapi.json') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ openapi: '3.1.0' }))
        return
      }

      res.writeHead(404, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ detail: 'Not Found' }))
    })

    await new Promise<void>((resolve) => {
      mockBackendServer.listen(0, '127.0.0.1', () => {
        backendPort = (mockBackendServer.address() as AddressInfo).port
        resolve()
      })
    })

    // 2. Start Vite dev server with proxy targeted at mockBackendServer
    viteDevServer = await createServer({
      configFile: false,
      root: process.cwd(),
      server: {
        host: '127.0.0.1',
        port: 0,
        proxy: createProxyConfig(`http://127.0.0.1:${backendPort}`),
      },
    })

    await viteDevServer.listen()
    vitePort = (viteDevServer.httpServer.address() as AddressInfo).port
  })

  afterAll(async () => {
    if (viteDevServer) {
      await viteDevServer.close()
    }
    if (mockBackendServer) {
      await new Promise<void>((resolve) => mockBackendServer.close(() => resolve()))
    }
    // Re-enable MSW mock server for any subsequent test suites
    mswServer.listen({ onUnhandledRequest: 'bypass' })
  })

  it('proxies /v1/health to backend and returns JSON {"status": "healthy"} with HTTP 200', async () => {
    const res = await fetch(`http://127.0.0.1:${vitePort}/v1/health`)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('application/json')
    const body = await res.json()
    expect(body).toEqual({ status: 'healthy' })
  })

  it('proxies /health to backend and returns JSON {"status": "healthy"} with HTTP 200', async () => {
    const res = await fetch(`http://127.0.0.1:${vitePort}/health`)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('application/json')
    const body = await res.json()
    expect(body).toEqual({ status: 'healthy' })
  })

  it('proxies /v1/refunds to backend and returns JSON payload with HTTP 200', async () => {
    const res = await fetch(`http://127.0.0.1:${vitePort}/v1/refunds`)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('application/json')
    const body = await res.json()
    expect(body).toEqual({ items: [{ id: 'ref-1', order_id: 'ord-1' }] })
  })

  it('proxies /static/... to backend rather than returning HTML index.html', async () => {
    const res = await fetch(`http://127.0.0.1:${vitePort}/static/uploads/evidence.png`)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('image/png')
    const text = await res.text()
    expect(text).toBe('mock-image-bytes')
  })

  it('proxies /docs and /openapi.json to backend', async () => {
    const docsRes = await fetch(`http://127.0.0.1:${vitePort}/docs`)
    expect(docsRes.status).toBe(200)
    const docsText = await docsRes.text()
    expect(docsText).toContain('FastAPI Docs')

    const openapiRes = await fetch(`http://127.0.0.1:${vitePort}/openapi.json`)
    expect(openapiRes.status).toBe(200)
    const openapiBody = await openapiRes.json()
    expect(openapiBody).toEqual({ openapi: '3.1.0' })
  })

  it('serves SPA fallback HTML for client-side routes like /queue', async () => {
    const res = await fetch(`http://127.0.0.1:${vitePort}/queue`, {
      headers: { Accept: 'text/html' },
    })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('text/html')
    const html = await res.text()
    expect(html.toLowerCase()).toContain('<!doctype html>')
    expect(html).toContain('<div id="root"></div>')
  })
})
