/// <reference types="vitest" />
import { defineConfig } from 'vite'
import { configDefaults } from 'vitest/config'
import react from '@vitejs/plugin-react'
import path from 'path'

export const getBackendTarget = (): string =>
  process.env.VITE_BACKEND_URL || process.env.BACKEND_URL || 'http://127.0.0.1:8000'

export const createProxyConfig = (target: string = getBackendTarget()) => ({
  '^/v1': {
    target,
    changeOrigin: true,
    secure: false,
  },
  '^/static': {
    target,
    changeOrigin: true,
    secure: false,
  },
  '^/health': {
    target,
    changeOrigin: true,
    secure: false,
  },
  '^/docs': {
    target,
    changeOrigin: true,
    secure: false,
  },
  '^/openapi.json': {
    target,
    changeOrigin: true,
    secure: false,
  },
})

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: createProxyConfig(),
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./vitest.setup.ts'],
    exclude: [...configDefaults.exclude, 'e2e/**', '**/e2e/**'],
  },
})

