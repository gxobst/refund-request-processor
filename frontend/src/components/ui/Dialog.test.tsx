import * as React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  __resetScrollLockCountForTesting,
  getActiveScrollLockCount,
} from './Dialog'
import { Button } from './Button'

describe('Dialog component', () => {
  beforeEach(() => {
    __resetScrollLockCountForTesting()
  })

  afterEach(() => {
    __resetScrollLockCountForTesting()
  })
  it('does not render content when isOpen is false', () => {
    render(
      <Dialog isOpen={false} onClose={vi.fn()}>
        <div>Dialog Content</div>
      </Dialog>
    )

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByText('Dialog Content')).not.toBeInTheDocument()
  })

  it('renders content with header, title, description, and footer when open', () => {
    render(
      <Dialog isOpen={true} onClose={vi.fn()}>
        <DialogHeader>
          <DialogTitle>Confirm Decision Override</DialogTitle>
          <DialogDescription>Are you sure you want to approve this refund?</DialogDescription>
        </DialogHeader>
        <div>Body Content Here</div>
        <DialogFooter>
          <Button variant="outline">Cancel</Button>
          <Button variant="destructive">Confirm Override</Button>
        </DialogFooter>
      </Dialog>
    )

    const dialog = screen.getByRole('dialog')
    expect(dialog).toBeInTheDocument()
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(screen.getByText('Confirm Decision Override')).toBeInTheDocument()
    expect(screen.getByText('Are you sure you want to approve this refund?')).toBeInTheDocument()
    expect(screen.getByText('Body Content Here')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /confirm override/i })).toBeInTheDocument()
  })

  it('calls onClose when clicking close button', () => {
    const handleClose = vi.fn()
    render(
      <Dialog isOpen={true} onClose={handleClose}>
        <div>Dialog Content</div>
      </Dialog>
    )

    const closeButton = screen.getByRole('button', { name: /close/i })
    fireEvent.click(closeButton)
    expect(handleClose).toHaveBeenCalledTimes(1)
  })

  it('calls onClose when clicking backdrop overlay', () => {
    const handleClose = vi.fn()
    render(
      <Dialog isOpen={true} onClose={handleClose}>
        <div>Dialog Content</div>
      </Dialog>
    )

    const backdrop = screen.getByTestId('dialog-backdrop')
    fireEvent.click(backdrop)
    expect(handleClose).toHaveBeenCalledTimes(1)
  })

  it('calls onClose when pressing Escape key', () => {
    const handleClose = vi.fn()
    render(
      <Dialog isOpen={true} onClose={handleClose}>
        <div>Dialog Content</div>
      </Dialog>
    )

    fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' })
    expect(handleClose).toHaveBeenCalledTimes(1)
  })

  it('stops event propagation when Escape key is pressed', () => {
    const handleClose = vi.fn()
    render(
      <Dialog isOpen={true} onClose={handleClose}>
        <div>Dialog Content</div>
      </Dialog>
    )

    const escapeEvent = new KeyboardEvent('keydown', {
      key: 'Escape',
      code: 'Escape',
      bubbles: true,
      cancelable: true,
    })
    const stopPropagationSpy = vi.spyOn(escapeEvent, 'stopPropagation')

    document.dispatchEvent(escapeEvent)

    expect(handleClose).toHaveBeenCalledTimes(1)
    expect(stopPropagationSpy).toHaveBeenCalled()
  })

  it('traps focus inside the dialog when tabbing', () => {
    render(
      <Dialog isOpen={true} onClose={vi.fn()}>
        <button id="first-btn" type="button">First Action</button>
        <button id="second-btn" type="button">Second Action</button>
      </Dialog>
    )

    const closeButton = screen.getByRole('button', { name: /close/i })
    const firstBtn = screen.getByRole('button', { name: /first action/i })
    const secondBtn = screen.getByRole('button', { name: /second action/i })

    expect(firstBtn).toBeInTheDocument()
    // First focusable element should receive focus on open (the close button)
    expect(document.activeElement).toBe(closeButton)

    // Focus last button and press Tab -> wraps to first focusable element
    secondBtn.focus()
    expect(document.activeElement).toBe(secondBtn)
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: false })
    expect(document.activeElement).toBe(closeButton)

    // Press Shift+Tab on first element -> wraps to last focusable element
    closeButton.focus()
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(secondBtn)
  })

  it('prevents default Tab when there are no focusable elements in dialog', () => {
    render(
      <Dialog isOpen={true} onClose={vi.fn()} showCloseButton={false}>
        <div>Non-focusable static content</div>
      </Dialog>
    )

    const tabEvent = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    })
    const preventDefaultSpy = vi.spyOn(tabEvent, 'preventDefault')

    document.dispatchEvent(tabEvent)

    expect(preventDefaultSpy).toHaveBeenCalled()
  })

  it('sets initial focus to the first focusable child when showCloseButton is false', () => {
    render(
      <Dialog isOpen={true} onClose={vi.fn()} showCloseButton={false}>
        <input data-testid="first-input" />
        <button>Submit</button>
      </Dialog>
    )

    expect(document.activeElement).toBe(screen.getByTestId('first-input'))
  })

  it('sets initial focus to the dialog container if no focusable elements are present', () => {
    render(
      <Dialog isOpen={true} onClose={vi.fn()} showCloseButton={false}>
        <p>No interactive controls</p>
      </Dialog>
    )

    expect(document.activeElement).toBe(screen.getByRole('dialog'))
  })

  it('maintains focus and cursor during sequential typing in an input inside Dialog', async () => {
    const user = userEvent.setup()

    function StatefulInputModal() {
      const [value, setValue] = React.useState('')
      // Pass a non-memoized inline callback on each render to simulate real-world parent components
      return (
        <Dialog isOpen={true} onClose={() => {}}>
          <input
            data-testid="test-input"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </Dialog>
      )
    }

    render(<StatefulInputModal />)
    const input = screen.getByTestId('test-input') as HTMLInputElement

    await user.click(input)
    expect(input).toHaveFocus()

    for (const char of 'ORD-9876') {
      await act(async () => {
        await user.type(input, char)
      })
      expect(input).toHaveFocus()
    }

    expect(input.value).toBe('ORD-9876')
    expect(input.selectionStart).toBe(8)
    expect(input.selectionEnd).toBe(8)
  })

  it('maintains focus during sequential typing in a textarea inside Dialog', async () => {
    const user = userEvent.setup()

    function StatefulTextareaModal() {
      const [value, setValue] = React.useState('')
      return (
        <Dialog isOpen={true} onClose={() => {}}>
          <textarea
            data-testid="test-textarea"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </Dialog>
      )
    }

    render(<StatefulTextareaModal />)
    const textarea = screen.getByTestId('test-textarea') as HTMLTextAreaElement

    await user.click(textarea)
    expect(textarea).toHaveFocus()

    for (const char of 'Text typing') {
      await act(async () => {
        await user.type(textarea, char)
      })
      expect(textarea).toHaveFocus()
    }

    expect(textarea.value).toBe('Text typing')
  })

  it('preserves focus on the active input when Dialog re-renders with updated onClose callback or props', () => {
    const handleClose1 = vi.fn()
    const handleClose2 = vi.fn()

    const { rerender } = render(
      <Dialog isOpen={true} onClose={handleClose1} className="theme-1">
        <input data-testid="active-input" />
        <button>Submit</button>
      </Dialog>
    )

    const input = screen.getByTestId('active-input')
    input.focus()
    expect(document.activeElement).toBe(input)

    // Re-render with brand new onClose reference and modified props
    rerender(
      <Dialog isOpen={true} onClose={handleClose2} className="theme-2">
        <input data-testid="active-input" />
        <button>Submit</button>
      </Dialog>
    )

    // Focus must remain on the active input, not stolen back to the close button
    expect(document.activeElement).toBe(input)

    // Escape key triggers the latest onClose callback
    fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' })
    expect(handleClose2).toHaveBeenCalledTimes(1)
    expect(handleClose1).not.toHaveBeenCalled()
  })

  it('restores focus to previously active element when dialog closes', () => {
    const trigger = document.createElement('button')
    trigger.setAttribute('data-testid', 'trigger-btn')
    document.body.appendChild(trigger)
    trigger.focus()
    expect(document.activeElement).toBe(trigger)

    const { rerender } = render(
      <Dialog isOpen={true} onClose={vi.fn()}>
        <input data-testid="dialog-input" />
      </Dialog>
    )

    // While dialog is open, trigger element is no longer active
    expect(document.activeElement).not.toBe(trigger)

    // When dialog closes, trigger element focus should be restored
    rerender(
      <Dialog isOpen={false} onClose={vi.fn()}>
        <input data-testid="dialog-input" />
      </Dialog>
    )

    expect(document.activeElement).toBe(trigger)
    document.body.removeChild(trigger)
  })

  describe('Scroll locking and reference counting', () => {
    it('sets document.body.style.overflow to "hidden" when dialog opens', () => {
      expect(document.body.style.overflow).toBe('')
      expect(getActiveScrollLockCount()).toBe(0)

      render(
        <Dialog isOpen={true} onClose={vi.fn()}>
          <div>Dialog Content</div>
        </Dialog>
      )

      expect(document.body.style.overflow).toBe('hidden')
      expect(getActiveScrollLockCount()).toBe(1)
    })

    it('restores document.body.style.overflow to "" when dialog closes', () => {
      const { rerender } = render(
        <Dialog isOpen={true} onClose={vi.fn()}>
          <div>Dialog Content</div>
        </Dialog>
      )

      expect(document.body.style.overflow).toBe('hidden')
      expect(getActiveScrollLockCount()).toBe(1)

      rerender(
        <Dialog isOpen={false} onClose={vi.fn()}>
          <div>Dialog Content</div>
        </Dialog>
      )

      expect(document.body.style.overflow).toBe('')
      expect(getActiveScrollLockCount()).toBe(0)
    })

    it('restores document.body.style.overflow to "" when an open dialog unmounts', () => {
      const { unmount } = render(
        <Dialog isOpen={true} onClose={vi.fn()}>
          <div>Dialog Content</div>
        </Dialog>
      )

      expect(document.body.style.overflow).toBe('hidden')
      expect(getActiveScrollLockCount()).toBe(1)

      unmount()

      expect(document.body.style.overflow).toBe('')
      expect(getActiveScrollLockCount()).toBe(0)
    })

    it('does not leave body scroll locked to "hidden" once all dialogs are closed when body overflow was already "hidden"', () => {
      document.body.style.overflow = 'hidden'

      const { rerender } = render(
        <Dialog isOpen={true} onClose={vi.fn()}>
          <div>Dialog Content</div>
        </Dialog>
      )

      expect(document.body.style.overflow).toBe('hidden')
      expect(getActiveScrollLockCount()).toBe(1)

      rerender(
        <Dialog isOpen={false} onClose={vi.fn()}>
          <div>Dialog Content</div>
        </Dialog>
      )

      expect(document.body.style.overflow).toBe('')
      expect(getActiveScrollLockCount()).toBe(0)
    })

    it('completely restores document.body.style.overflow to "" after each closure when opening and closing multiple dialogs successively', () => {
      function SuccessiveDialogs() {
        const [activeDialog, setActiveDialog] = React.useState<'A' | 'B' | null>(null)
        return (
          <div>
            <button data-testid="open-a" onClick={() => setActiveDialog('A')}>Open A</button>
            <button data-testid="open-b" onClick={() => setActiveDialog('B')}>Open B</button>
            <button data-testid="close" onClick={() => setActiveDialog(null)}>Close</button>
            <Dialog isOpen={activeDialog === 'A'} onClose={() => setActiveDialog(null)}>
              <div>Dialog A</div>
            </Dialog>
            <Dialog isOpen={activeDialog === 'B'} onClose={() => setActiveDialog(null)}>
              <div>Dialog B</div>
            </Dialog>
          </div>
        )
      }

      render(<SuccessiveDialogs />)

      expect(document.body.style.overflow).toBe('')
      expect(getActiveScrollLockCount()).toBe(0)

      // Open Dialog A
      fireEvent.click(screen.getByTestId('open-a'))
      expect(document.body.style.overflow).toBe('hidden')
      expect(getActiveScrollLockCount()).toBe(1)

      // Close Dialog A
      fireEvent.click(screen.getByTestId('close'))
      expect(document.body.style.overflow).toBe('')
      expect(getActiveScrollLockCount()).toBe(0)

      // Open Dialog B
      fireEvent.click(screen.getByTestId('open-b'))
      expect(document.body.style.overflow).toBe('hidden')
      expect(getActiveScrollLockCount()).toBe(1)

      // Close Dialog B
      fireEvent.click(screen.getByTestId('close'))
      expect(document.body.style.overflow).toBe('')
      expect(getActiveScrollLockCount()).toBe(0)
    })

    it('maintains document.body.style.overflow as "hidden" while either dialog is open concurrently or nested, and restores "" once both close', () => {
      function ConcurrentDialogs() {
        const [isAOpen, setIsAOpen] = React.useState(true)
        const [isBOpen, setIsBOpen] = React.useState(true)
        return (
          <div>
            <button data-testid="close-a" onClick={() => setIsAOpen(false)}>Close A</button>
            <button data-testid="close-b" onClick={() => setIsBOpen(false)}>Close B</button>
            <Dialog isOpen={isAOpen} onClose={() => setIsAOpen(false)}>
              <div>Dialog A</div>
            </Dialog>
            <Dialog isOpen={isBOpen} onClose={() => setIsBOpen(false)}>
              <div>Dialog B</div>
            </Dialog>
          </div>
        )
      }

      render(<ConcurrentDialogs />)

      // Both dialogs open -> count = 2, overflow = 'hidden'
      expect(document.body.style.overflow).toBe('hidden')
      expect(getActiveScrollLockCount()).toBe(2)

      // Close Dialog A -> Dialog B is still open, count = 1, overflow still 'hidden'
      fireEvent.click(screen.getByTestId('close-a'))
      expect(document.body.style.overflow).toBe('hidden')
      expect(getActiveScrollLockCount()).toBe(1)

      // Close Dialog B -> all closed, count = 0, overflow restored to ''
      fireEvent.click(screen.getByTestId('close-b'))
      expect(document.body.style.overflow).toBe('')
      expect(getActiveScrollLockCount()).toBe(0)
    })

    it('handles closing the nested dialog before the outer dialog without prematurely unlocking', () => {
      function NestedDialogs() {
        const [isAOpen, setIsAOpen] = React.useState(true)
        const [isBOpen, setIsBOpen] = React.useState(true)
        return (
          <div>
            <button data-testid="close-a" onClick={() => setIsAOpen(false)}>Close A</button>
            <button data-testid="close-b" onClick={() => setIsBOpen(false)}>Close B</button>
            <Dialog isOpen={isAOpen} onClose={() => setIsAOpen(false)}>
              <div>Dialog A</div>
            </Dialog>
            <Dialog isOpen={isBOpen} onClose={() => setIsBOpen(false)}>
              <div>Dialog B</div>
            </Dialog>
          </div>
        )
      }

      render(<NestedDialogs />)

      expect(getActiveScrollLockCount()).toBe(2)
      expect(document.body.style.overflow).toBe('hidden')

      // Close Dialog B first
      fireEvent.click(screen.getByTestId('close-b'))
      expect(document.body.style.overflow).toBe('hidden')
      expect(getActiveScrollLockCount()).toBe(1)

      // Now close Dialog A
      fireEvent.click(screen.getByTestId('close-a'))
      expect(document.body.style.overflow).toBe('')
      expect(getActiveScrollLockCount()).toBe(0)
    })
  })
})
