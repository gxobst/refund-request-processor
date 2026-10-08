import * as React from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'

let activeScrollLockCount = 0

export function lockScroll(): void {
  if (typeof document === 'undefined') return
  if (activeScrollLockCount === 0) {
    document.body.style.overflow = 'hidden'
  }
  activeScrollLockCount++
}

export function unlockScroll(): void {
  if (typeof document === 'undefined') return
  activeScrollLockCount = Math.max(0, activeScrollLockCount - 1)
  if (activeScrollLockCount === 0) {
    document.body.style.overflow = ''
  }
}

export function getActiveScrollLockCount(): number {
  return activeScrollLockCount
}

export function __resetScrollLockCountForTesting(): void {
  activeScrollLockCount = 0
  if (typeof document !== 'undefined') {
    document.body.style.overflow = ''
  }
}

export interface DialogProps {
  isOpen: boolean
  onClose: () => void
  children: React.ReactNode
  className?: string
  showCloseButton?: boolean
  'aria-labelledby'?: string
  'aria-describedby'?: string
  'data-testid'?: string
}

export function Dialog({
  isOpen,
  onClose,
  children,
  className,
  showCloseButton = true,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': ariaDescribedBy,
  'data-testid': dataTestId,
}: DialogProps) {
  const dialogRef = React.useRef<HTMLDivElement>(null)
  const previousActiveElement = React.useRef<HTMLElement | null>(null)
  const onCloseRef = React.useRef(onClose)
  onCloseRef.current = onClose
  const hasInitialFocusRef = React.useRef(false)

  // Handle Escape key, focus trapping, and initial focus
  React.useEffect(() => {
    if (!isOpen) {
      hasInitialFocusRef.current = false
      return
    }

    // Save previous active element to restore upon closing
    previousActiveElement.current = document.activeElement as HTMLElement

    // Body scroll lock
    lockScroll()

    const getFocusableElements = (): HTMLElement[] => {
      if (!dialogRef.current) return []
      const focusableSelector =
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      const elements = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(focusableSelector)
      ).filter(
        (el) => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true'
      )
      return elements
    }

    // Set initial focus only once when dialog transitions to open
    if (!hasInitialFocusRef.current) {
      const focusable = getFocusableElements()
      if (focusable.length > 0) {
        focusable[0].focus()
      } else if (dialogRef.current) {
        dialogRef.current.focus()
      }
      hasInitialFocusRef.current = true
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onCloseRef.current()
        return
      }

      if (event.key === 'Tab') {
        const focusableElements = getFocusableElements()
        if (focusableElements.length === 0) {
          event.preventDefault()
          return
        }

        const firstElement = focusableElements[0]
        const lastElement = focusableElements[focusableElements.length - 1]

        if (event.shiftKey) {
          if (document.activeElement === firstElement) {
            event.preventDefault()
            lastElement.focus()
          }
        } else {
          if (document.activeElement === lastElement) {
            event.preventDefault()
            firstElement.focus()
          }
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown)

    return () => {
      hasInitialFocusRef.current = false
      unlockScroll()
      document.removeEventListener('keydown', handleKeyDown)
      if (previousActiveElement.current?.focus) {
        previousActiveElement.current.focus()
      }
    }
  }, [isOpen])

  if (!isOpen) return null

  const content = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
      role="presentation"
    >
      {/* Backdrop overlay with blur */}
      <div
        data-testid="dialog-backdrop"
        aria-hidden="true"
        onClick={() => onCloseRef.current()}
        className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm transition-opacity"
      />

      {/* Dialog container */}
      <div
        ref={dialogRef}
        role="dialog"
        data-testid={dataTestId}
        aria-modal="true"
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        tabIndex={-1}
        className={cn(
          'relative z-50 w-full max-w-lg rounded-lg border border-slate-200 bg-white p-6 shadow-xl outline-none transition-all',
          'animate-in fade-in zoom-in-95 duration-150',
          className
        )}
      >
        {showCloseButton && (
          <button
            type="button"
            onClick={() => onCloseRef.current()}
            aria-label="Close"
            className="absolute right-4 top-4 rounded-sm text-slate-400 opacity-70 transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-slate-400 focus:ring-offset-2"
          >
            <X className="h-4 w-4" />
            <span className="sr-only">Close</span>
          </button>
        )}
        {children}
      </div>
    </div>
  )

  if (typeof document !== 'undefined') {
    return createPortal(content, document.body)
  }

  return content
}

export const DialogHeader = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn('flex flex-col space-y-1.5 text-left', className)}
    {...props}
  />
))
DialogHeader.displayName = 'DialogHeader'

export const DialogTitle = React.forwardRef<
  HTMLHeadingElement,
  React.HTMLAttributes<HTMLHeadingElement>
>(({ className, ...props }, ref) => (
  <h2
    ref={ref}
    className={cn(
      'text-lg font-semibold leading-none tracking-tight text-slate-900',
      className
    )}
    {...props}
  />
))
DialogTitle.displayName = 'DialogTitle'

export const DialogDescription = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, ...props }, ref) => (
  <p
    ref={ref}
    className={cn('text-sm text-slate-500', className)}
    {...props}
  />
))
DialogDescription.displayName = 'DialogDescription'

export const DialogFooter = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn(
      'flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2 mt-6',
      className
    )}
    {...props}
  />
))
DialogFooter.displayName = 'DialogFooter'
