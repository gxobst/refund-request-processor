import * as React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import {
  Drawer,
  DrawerHeader,
  DrawerTitle,
  DrawerDescription,
  DrawerContent,
  DrawerFooter,
  getActiveScrollLockCount,
  __resetScrollLockCountForTesting,
} from './Drawer'
import { Dialog } from './Dialog'
import { Button } from './Button'

describe('Drawer component', () => {
  beforeEach(() => {
    __resetScrollLockCountForTesting()
  })

  afterEach(() => {
    __resetScrollLockCountForTesting()
  })
  it('does not render content when isOpen is false', () => {
    render(
      <Drawer isOpen={false} onClose={vi.fn()}>
        <div>Drawer Body</div>
      </Drawer>
    )

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByText('Drawer Body')).not.toBeInTheDocument()
  })

  it('renders slide-over container with header, content, and footer when open', () => {
    render(
      <Drawer isOpen={true} onClose={vi.fn()}>
        <DrawerHeader>
          <DrawerTitle>Refund Request #REF-12345</DrawerTitle>
          <DrawerDescription>Multi-agent evaluation trace & details</DrawerDescription>
        </DrawerHeader>
        <DrawerContent>
          <div>Inspection content details</div>
        </DrawerContent>
        <DrawerFooter>
          <Button variant="outline">Close</Button>
          <Button variant="success">Approve Refund</Button>
        </DrawerFooter>
      </Drawer>
    )

    const drawer = screen.getByRole('dialog')
    expect(drawer).toBeInTheDocument()
    expect(drawer).toHaveAttribute('aria-modal', 'true')
    expect(screen.getByText('Refund Request #REF-12345')).toBeInTheDocument()
    expect(screen.getByText('Multi-agent evaluation trace & details')).toBeInTheDocument()
    expect(screen.getByText('Inspection content details')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /approve refund/i })).toBeInTheDocument()
  })

  it('calls onClose when clicking close button', () => {
    const handleClose = vi.fn()
    render(
      <Drawer isOpen={true} onClose={handleClose}>
        <div>Drawer Body</div>
      </Drawer>
    )

    const closeBtn = screen.getByTestId('drawer-close-button')
    fireEvent.click(closeBtn)
    expect(handleClose).toHaveBeenCalledTimes(1)
  })

  it('calls onClose when clicking backdrop overlay', () => {
    const handleClose = vi.fn()
    render(
      <Drawer isOpen={true} onClose={handleClose}>
        <div>Drawer Body</div>
      </Drawer>
    )

    const backdrop = screen.getByTestId('drawer-backdrop')
    fireEvent.click(backdrop)
    expect(handleClose).toHaveBeenCalledTimes(1)
  })

  it('calls onClose when pressing Escape key', () => {
    const handleClose = vi.fn()
    render(
      <Drawer isOpen={true} onClose={handleClose}>
        <div>Drawer Body</div>
      </Drawer>
    )

    fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' })
    expect(handleClose).toHaveBeenCalledTimes(1)
  })

  it('traps focus inside the drawer when tabbing', () => {
    render(
      <Drawer isOpen={true} onClose={vi.fn()}>
        <button id="first-action" type="button">First Action</button>
        <button id="second-action" type="button">Second Action</button>
      </Drawer>
    )

    const closeButton = screen.getByTestId('drawer-close-button')
    const firstBtn = screen.getByRole('button', { name: /first action/i })
    const secondBtn = screen.getByRole('button', { name: /second action/i })

    expect(firstBtn).toBeInTheDocument()
    // Initial focus on the close button
    expect(document.activeElement).toBe(closeButton)

    // Tab from last element wraps to first
    secondBtn.focus()
    expect(document.activeElement).toBe(secondBtn)
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: false })
    expect(document.activeElement).toBe(closeButton)

    // Shift-Tab from first element wraps to last
    closeButton.focus()
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(secondBtn)
  })

  describe('Scroll locking and coordination with Dialog', () => {
    it('locks body scroll to "hidden" when drawer opens and restores "" when closed', () => {
      expect(document.body.style.overflow).toBe('')
      expect(getActiveScrollLockCount()).toBe(0)

      const { rerender } = render(
        <Drawer isOpen={true} onClose={vi.fn()}>
          <div>Drawer Content</div>
        </Drawer>
      )

      expect(document.body.style.overflow).toBe('hidden')
      expect(getActiveScrollLockCount()).toBe(1)

      rerender(
        <Drawer isOpen={false} onClose={vi.fn()}>
          <div>Drawer Content</div>
        </Drawer>
      )

      expect(document.body.style.overflow).toBe('')
      expect(getActiveScrollLockCount()).toBe(0)
    })

    it('restores body scroll to "" when drawer unmounts', () => {
      const { unmount } = render(
        <Drawer isOpen={true} onClose={vi.fn()}>
          <div>Drawer Content</div>
        </Drawer>
      )

      expect(document.body.style.overflow).toBe('hidden')
      expect(getActiveScrollLockCount()).toBe(1)

      unmount()

      expect(document.body.style.overflow).toBe('')
      expect(getActiveScrollLockCount()).toBe(0)
    })

    it('coordinates scroll locking when opening a modal dialog on top of an active drawer', () => {
      function DrawerWithModal() {
        const [isDrawerOpen, setIsDrawerOpen] = React.useState(true)
        const [isModalOpen, setIsModalOpen] = React.useState(false)

        return (
          <div>
            <button data-testid="open-modal-btn" onClick={() => setIsModalOpen(true)}>
              Open Modal
            </button>
            <button data-testid="close-modal-btn" onClick={() => setIsModalOpen(false)}>
              Close Modal
            </button>
            <button data-testid="close-drawer-btn" onClick={() => setIsDrawerOpen(false)}>
              Close Drawer
            </button>
            <Drawer isOpen={isDrawerOpen} onClose={() => setIsDrawerOpen(false)}>
              <div>Drawer Content</div>
            </Drawer>
            <Dialog isOpen={isModalOpen} onClose={() => setIsModalOpen(false)}>
              <div>Modal Content</div>
            </Dialog>
          </div>
        )
      }

      render(<DrawerWithModal />)

      // Step 1: Drawer starts open
      expect(document.body.style.overflow).toBe('hidden')
      expect(getActiveScrollLockCount()).toBe(1)

      // Step 2: Open modal dialog from drawer
      fireEvent.click(screen.getByTestId('open-modal-btn'))
      expect(document.body.style.overflow).toBe('hidden')
      expect(getActiveScrollLockCount()).toBe(2)

      // Step 3: Close modal dialog -> drawer remains open, body scroll MUST stay locked
      fireEvent.click(screen.getByTestId('close-modal-btn'))
      expect(document.body.style.overflow).toBe('hidden')
      expect(getActiveScrollLockCount()).toBe(1)

      // Step 4: Close drawer -> all overlays closed, body scroll MUST be restored
      fireEvent.click(screen.getByTestId('close-drawer-btn'))
      expect(document.body.style.overflow).toBe('')
      expect(getActiveScrollLockCount()).toBe(0)
    })

    it('coordinates scroll locking when drawer closes before the dialog closes', () => {
      function DrawerAndModal() {
        const [isDrawerOpen, setIsDrawerOpen] = React.useState(true)
        const [isModalOpen, setIsModalOpen] = React.useState(true)

        return (
          <div>
            <button data-testid="close-drawer" onClick={() => setIsDrawerOpen(false)}>
              Close Drawer
            </button>
            <button data-testid="close-modal" onClick={() => setIsModalOpen(false)}>
              Close Modal
            </button>
            <Drawer isOpen={isDrawerOpen} onClose={() => setIsDrawerOpen(false)}>
              <div>Drawer Content</div>
            </Drawer>
            <Dialog isOpen={isModalOpen} onClose={() => setIsModalOpen(false)}>
              <div>Modal Content</div>
            </Dialog>
          </div>
        )
      }

      render(<DrawerAndModal />)

      // Both open
      expect(document.body.style.overflow).toBe('hidden')
      expect(getActiveScrollLockCount()).toBe(2)

      // Close drawer first -> modal is still open, scroll stays locked
      fireEvent.click(screen.getByTestId('close-drawer'))
      expect(document.body.style.overflow).toBe('hidden')
      expect(getActiveScrollLockCount()).toBe(1)

      // Close modal second -> all closed, scroll restored
      fireEvent.click(screen.getByTestId('close-modal'))
      expect(document.body.style.overflow).toBe('')
      expect(getActiveScrollLockCount()).toBe(0)
    })
  })
})
