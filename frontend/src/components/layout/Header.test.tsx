import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { RoleProvider } from '@/context/RoleContext'
import { Header } from './Header'

describe('Header component', () => {
  it('renders application branding and default operational status', () => {
    render(<Header />)

    expect(screen.getByText('AI Refund Request Processor')).toBeInTheDocument()
    expect(screen.getByText('Back Office')).toBeInTheDocument()

    const badge = screen.getByTestId('system-health-badge')
    expect(badge).toHaveTextContent('System Operational')

    const polling = screen.getByTestId('polling-status')
    expect(polling).toHaveTextContent(/Idle/i)
  })

  it('renders offline system health badge', () => {
    render(<Header systemHealth="offline" />)

    const badge = screen.getByTestId('system-health-badge')
    expect(badge).toHaveTextContent('System Offline')
  })

  it('renders polling indicator when isPolling is true', () => {
    render(<Header isPolling={true} pollingIntervalSeconds={3} />)

    const polling = screen.getByTestId('polling-status')
    expect(polling).toHaveTextContent(/Live - polling every 3s/i)
  })

  it('triggers onManualRefresh when refresh button clicked', () => {
    const handleRefresh = vi.fn()
    render(<Header onManualRefresh={handleRefresh} />)

    const refreshBtn = screen.getByRole('button', { name: /refresh refund queue/i })
    expect(refreshBtn).toBeInTheDocument()

    fireEvent.click(refreshBtn)
    expect(handleRefresh).toHaveBeenCalledTimes(1)
  })

  it('renders role switcher with approval limit text and cycles roles on click', () => {
    render(
      <RoleProvider initialRole="supervisor">
        <Header />
      </RoleProvider>
    )

    const roleSwitcher = screen.getByTestId('role-switcher')
    expect(roleSwitcher).toBeInTheDocument()
    // Default role is Supervisor ($500)
    expect(roleSwitcher).toHaveTextContent('Supervisor ($500)')
    expect(roleSwitcher).toHaveAttribute(
      'title',
      'Operator roles govern refund approval limits: Agent ($100), Supervisor ($500), Senior Manager ($2,500)'
    )

    // Cycle to Senior Manager ($2,500)
    fireEvent.click(roleSwitcher)
    expect(roleSwitcher).toHaveTextContent('Senior Manager ($2,500)')

    // Cycle to Agent ($100)
    fireEvent.click(roleSwitcher)
    expect(roleSwitcher).toHaveTextContent('Agent ($100)')

    // Cycle back to Supervisor ($500)
    fireEvent.click(roleSwitcher)
    expect(roleSwitcher).toHaveTextContent('Supervisor ($500)')
  })

  it('renders demo Cognito auth controls with explanatory text and toggles auth state', () => {
    render(
      <RoleProvider>
        <Header />
      </RoleProvider>
    )

    // Initial state: simulated / unauthenticated
    const authBadge = screen.getByTestId('auth-status-badge')
    expect(authBadge).toBeInTheDocument()
    expect(authBadge).toHaveTextContent('Dev Mode: Simulated')
    expect(authBadge).toHaveAttribute(
      'title',
      'Simulates Amazon Cognito JWT authentication tokens and RBAC claims for testing back-office permissions'
    )

    const authButton = screen.getByTestId('auth-token-button')
    expect(authButton).toBeInTheDocument()
    expect(authButton).toHaveTextContent('Sign in with Cognito (Demo)')

    // Click to sign in
    fireEvent.click(authButton)
    expect(authBadge).toHaveTextContent(/Cognito: Connected/i)
    expect(authButton).toHaveTextContent('Sign out')

    // Click to sign out
    fireEvent.click(authButton)
    expect(authBadge).toHaveTextContent('Dev Mode: Simulated')
    expect(authButton).toHaveTextContent('Sign in with Cognito (Demo)')
  })

  it('displays tooltips on hover for role switcher and demo auth controls', () => {
    vi.useFakeTimers()

    render(
      <RoleProvider>
        <Header />
      </RoleProvider>
    )

    const roleSwitcher = screen.getByTestId('role-switcher')
    fireEvent.mouseEnter(roleSwitcher)

    act(() => {
      vi.advanceTimersByTime(150)
    })

    const tooltips = screen.getAllByRole('tooltip')
    const roleTooltip = tooltips.find((el) =>
      el.textContent?.includes('Operator roles govern refund approval limits')
    )
    expect(roleTooltip).toBeInTheDocument()
    expect(roleTooltip).toHaveTextContent(/Agent \(\$100\), Supervisor \(\$500\), Senior Manager \(\$2,500\)/i)

    const authBadge = screen.getByTestId('auth-status-badge')
    fireEvent.mouseEnter(authBadge)

    act(() => {
      vi.advanceTimersByTime(150)
    })

    const updatedTooltips = screen.getAllByRole('tooltip')
    const authTooltip = updatedTooltips.find((el) =>
      el.textContent?.includes('Simulates Amazon Cognito JWT')
    )
    expect(authTooltip).toBeInTheDocument()

    vi.useRealTimers()
  })
})
