import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { BuyForm } from './BuyForm'
import { SellForm } from './SellForm'
import { TradePanel } from './TradePanel'
import { useWalletStore } from '../../hooks/useWallet'

const TEST_CURVE_ID = 'CD2BJZ7U3XINI6FAS3TNYFPURAFADHI3TOHTGDK2FJXWQ4DZYBHXDVBO'

vi.mock('../../hooks/useSoroban', () => ({
  useSoroban: () => ({
    bondingCurve: () => ({
      quoteBuy: vi.fn().mockResolvedValue({ cost: '20000000', fee: '200000' }),
      quoteSell: vi.fn().mockResolvedValue({ payout: '10000000', fee: '100000' }),
      buy: vi.fn().mockResolvedValue({ amount: '20200000', hash: 'real_tx_hash_buy' }),
      sell: vi.fn().mockResolvedValue({ amount: '9900000', hash: 'real_tx_hash_sell' }),
    }),
  }),
}))

describe('Trade Forms (BuyForm, SellForm, TradePanel)', () => {
  beforeEach(() => {
    useWalletStore.setState({
      address: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
      balance: '1000.00',
      isConnected: true,
      isConnecting: false,
      error: null,
      signTransaction: vi.fn().mockResolvedValue('AAAA...'),
    })
  })

  describe('Wallet Gating', () => {
    it('renders Connect CTA when wallet is disconnected in BuyForm', () => {
      const connectMock = vi.fn()
      useWalletStore.setState({ isConnected: false, address: null, connect: connectMock })

      render(<BuyForm curveContractId={TEST_CURVE_ID} tokenSymbol="FORGE" />)
      const connectBtn = screen.getByRole('button', { name: /Connect Freighter to Buy/i })
      expect(connectBtn).toBeInTheDocument()

      fireEvent.click(connectBtn)
      expect(connectMock).toHaveBeenCalledTimes(1)
    })

    it('renders Connect CTA when wallet is disconnected in SellForm', () => {
      const connectMock = vi.fn()
      useWalletStore.setState({ isConnected: false, address: null, connect: connectMock })

      render(<SellForm curveContractId={TEST_CURVE_ID} tokenSymbol="FORGE" />)
      const connectBtn = screen.getByRole('button', { name: /Connect Freighter to Sell/i })
      expect(connectBtn).toBeInTheDocument()

      fireEvent.click(connectBtn)
      expect(connectMock).toHaveBeenCalledTimes(1)
    })

    it('renders Connect prompt in TradePanel when wallet is disconnected', () => {
      useWalletStore.setState({ isConnected: false, address: null })
      render(<TradePanel curveContractId={TEST_CURVE_ID} tokenSymbol="FORGE" />)
      expect(screen.getByText(/Connect wallet to trade \$FORGE/i)).toBeInTheDocument()
    })
  })

  describe('BuyForm', () => {
    it('renders amount input and buy button', () => {
      render(<BuyForm curveContractId={TEST_CURVE_ID} tokenSymbol="FORGE" tokenPrice="0.005" />)
      expect(screen.getByLabelText(/Amount \(FORGE\)/i)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /Buy FORGE/i })).toBeInTheDocument()
    })

    it('opens confirmation modal and submits real buy transaction', async () => {
      const onSuccess = vi.fn()
      render(<BuyForm curveContractId={TEST_CURVE_ID} tokenSymbol="FORGE" onSuccess={onSuccess} />)

      const amountInput = screen.getByLabelText(/Amount \(FORGE\)/i)
      fireEvent.change(amountInput, { target: { value: '100' } })

      const buyBtn = screen.getByRole('button', { name: /Buy FORGE/i })
      fireEvent.click(buyBtn)

      const confirmBtn = screen.getByRole('button', { name: 'Confirm & Sign' })
      expect(confirmBtn).toBeInTheDocument()
      fireEvent.click(confirmBtn)

      await waitFor(() => {
        expect(screen.getByText(/Purchased 100 FORGE on-chain/i)).toBeInTheDocument()
      })
      expect(onSuccess).toHaveBeenCalledWith({ amount: '100', txHash: 'real_tx_hash_buy' })
    })
  })

  describe('SellForm', () => {
    it('renders balance and allows setting max balance', () => {
      render(<SellForm curveContractId={TEST_CURVE_ID} tokenSymbol="FORGE" userBalance="500" />)
      const maxBtn = screen.getByText(/Balance: 500 \(Max\)/i)
      fireEvent.click(maxBtn)

      const amountInput = screen.getByLabelText(/Amount \(FORGE\)/i) as HTMLInputElement
      expect(amountInput.value).toBe('500')
    })

    it('opens confirmation modal and submits real sell transaction', async () => {
      const onSuccess = vi.fn()
      render(
        <SellForm
          curveContractId={TEST_CURVE_ID}
          tokenSymbol="FORGE"
          userBalance="500"
          onSuccess={onSuccess}
        />,
      )

      const amountInput = screen.getByLabelText(/Amount \(FORGE\)/i)
      fireEvent.change(amountInput, { target: { value: '50' } })

      const sellBtn = screen.getByRole('button', { name: /Sell FORGE/i })
      fireEvent.click(sellBtn)

      const confirmBtn = screen.getByRole('button', { name: 'Confirm & Sign' })
      expect(confirmBtn).toBeInTheDocument()
      fireEvent.click(confirmBtn)

      await waitFor(() => {
        expect(screen.getByText(/Sold 50 FORGE on-chain/i)).toBeInTheDocument()
      })
      expect(onSuccess).toHaveBeenCalledWith({ amount: '50', txHash: 'real_tx_hash_sell' })
    })
  })

  describe('TradePanel', () => {
    it('switches between Buy and Sell tabs', () => {
      render(<TradePanel curveContractId={TEST_CURVE_ID} tokenSymbol="FORGE" />)
      expect(screen.getByRole('button', { name: /Buy FORGE/i })).toBeInTheDocument()

      const sellTab = screen.getByRole('button', { name: /^Sell$/i })
      fireEvent.click(sellTab)

      expect(screen.getByRole('button', { name: /Sell FORGE/i })).toBeInTheDocument()
    })
  })
})
