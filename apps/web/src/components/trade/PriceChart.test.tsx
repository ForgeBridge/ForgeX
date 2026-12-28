import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { PriceChart } from './PriceChart'

vi.mock('lightweight-charts', () => {
  const mockSeries = {
    setData: vi.fn(),
  }
  const mockChart = {
    addAreaSeries: vi.fn().mockReturnValue(mockSeries),
    timeScale: vi.fn().mockReturnValue({ fitContent: vi.fn() }),
    applyOptions: vi.fn(),
    remove: vi.fn(),
  }
  return {
    createChart: vi.fn().mockReturnValue(mockChart),
    ColorType: { Solid: 'solid' },
  }
})

global.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as any

const sampleData = [
  { time: 1700000000, value: 0.0001 },
  { time: 1700003600, value: 0.00015 },
  { time: 1700007200, value: 0.0002 },
]

describe('PriceChart', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows honest empty state without demo data when no real points exist', () => {
    render(<PriceChart symbol="FORGE" currentPrice="0.0025" />)

    expect(screen.getByText(/FORGE Live Spot Price/i)).toBeInTheDocument()
    expect(screen.getAllByText(/0.0025/i).length).toBeGreaterThan(0)
    expect(screen.getByTestId('price-chart-empty')).toBeInTheDocument()
  })

  it('renders chart canvas and time range controls when real data points are provided', () => {
    render(<PriceChart data={sampleData} symbol="FORGE" currentPrice="0.0002" />)

    expect(screen.getByTestId('price-chart-canvas')).toBeInTheDocument()
    const btn7d = screen.getByRole('button', { name: 'Show 7D price range' })
    fireEvent.click(btn7d)
    expect(btn7d).toHaveAttribute('aria-pressed', 'true')
  })
})
