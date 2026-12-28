'use client'

import { useEffect, useState } from 'react'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { useWalletStore } from '../../hooks/useWallet'
import { useSoroban } from '../../hooks/useSoroban'
import { useTradeStore } from '../../hooks/useBondingCurve'
import { useToastStore } from '../../hooks/useToast'
import { parseTokenAmount } from '@forgex/sdk'
import { STROOPS_PER_XLM } from '../../lib/constants'
import { sanitizeNumericInput, validateTradeAmount } from '../../lib/inputGuards'
import { QuotePreview } from './QuotePreview'
import { TransactionConfirmationModal, OrderDetails } from './TransactionConfirmationModal'

export interface SellFormProps {
  curveContractId?: string
  tokenSymbol?: string
  tokenDecimals?: number
  tokenPrice?: string
  userBalance?: string
  onSuccess?: (result: { amount: string; txHash: string }) => void
}

export function SellForm({
  curveContractId,
  tokenSymbol = 'TOKEN',
  tokenDecimals = 7,
  tokenPrice = '0',
  userBalance = '0',
  onSuccess,
}: SellFormProps) {
  const [amount, setAmount] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [showConfirmModal, setShowConfirmModal] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [lastTxHash, setLastTxHash] = useState<string | null>(null)
  const [liveQuote, setLiveQuote] = useState<{
    payoutStroops: bigint
    feeStroops: bigint
  } | null>(null)

  const { isConnected, address, connect, network, signTransaction, fetchBalance } =
    useWalletStore()
  const { addToast, updateToast } = useToastStore()
  const soroban = useSoroban()
  const slippage = useTradeStore((state) => state.slippage)
  const triggerRefresh = useTradeStore((state) => state.triggerRefresh)

  useEffect(() => {
    const trimmed = amount.trim()
    if (!curveContractId || !trimmed || Number.parseFloat(trimmed) <= 0) {
      setLiveQuote(null)
      return
    }
    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        const baseUnits = parseTokenAmount(trimmed, tokenDecimals).toString()
        if (BigInt(baseUnits) <= 0n) return
        const q = await soroban.bondingCurve(curveContractId).quoteSell(baseUnits)
        if (!cancelled) {
          setLiveQuote({
            payoutStroops: BigInt(q.payout),
            feeStroops: BigInt(q.fee),
          })
        }
      } catch {
        if (!cancelled) setLiveQuote(null)
      }
    }, 200)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [amount, curveContractId, soroban, tokenDecimals])

  const numAmount = Number.parseFloat(amount) || 0
  const unitPrice = Number.parseFloat(tokenPrice) || 0
  const grossPayoutXlm = liveQuote
    ? Number(liveQuote.payoutStroops) / STROOPS_PER_XLM
    : numAmount * unitPrice
  const feeXlm = liveQuote
    ? Number(liveQuote.feeStroops) / STROOPS_PER_XLM
    : grossPayoutXlm * 0.01
  const netPayoutXlm = Math.max(0, grossPayoutXlm - feeXlm)
  const minPayoutXlm = netPayoutXlm * (1 - slippage / 100)

  const orderDetails: OrderDetails | null = address
    ? {
        type: 'sell',
        tokenSymbol,
        tokenAmount: amount,
        estimatedCostOrPayout: netPayoutXlm.toFixed(6),
        minReceivedOrMaxCost: minPayoutXlm.toFixed(6),
        fee: feeXlm.toFixed(6),
        slippagePercent: slippage,
        accountAddress: address,
      }
    : null

  const handleAmountChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const sanitized = sanitizeNumericInput(e.target.value, tokenDecimals)
    setAmount(sanitized)
    if (error) setError(null)
  }

  const handleOpenConfirm = (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setSuccessMessage(null)

    if (!isConnected || !address) {
      connect()
      return
    }

    if (!curveContractId) {
      setError('Curve contract address is missing for this token')
      return
    }

    const validation = validateTradeAmount(amount, {
      maxAmount: userBalance,
      maxDecimals: tokenDecimals,
      tokenSymbol,
    })

    if (!validation.isValid) {
      setError(validation.error || 'Invalid amount')
      return
    }

    setShowConfirmModal(true)
  }

  const handleExecuteSell = async () => {
    if (!address || !curveContractId) return
    if (!signTransaction) {
      setError('Wallet signer is not available. Reconnect Freighter and try again.')
      setShowConfirmModal(false)
      return
    }

    setIsSubmitting(true)
    const trimmed = amount.trim()
    const pendingToastId = addToast({
      type: 'pending',
      title: 'Submitting Sell Order',
      message: `Selling ${trimmed} ${tokenSymbol} on Stellar ${network}...`,
    })

    try {
      const amountInBaseUnits = parseTokenAmount(trimmed, tokenDecimals).toString()
      const curveClient = soroban.bondingCurve(curveContractId)

      const quote = await curveClient.quoteSell(amountInBaseUnits)
      const netStroops = BigInt(quote.payout) - BigInt(quote.fee)
      if (netStroops <= 0n) {
        throw new Error('Sell amount too small: net payout is 0 stroops')
      }
      const slippageBps = BigInt(Math.max(0, Math.round(slippage * 100)))
      const minPayoutStroops =
        netStroops - (netStroops * slippageBps) / 10_000n
      const deadline = Math.floor(Date.now() / 1000) + 600

      const result = await curveClient.sell(
        address,
        amountInBaseUnits,
        (minPayoutStroops > 0n ? minPayoutStroops : 1n).toString(),
        deadline,
        {
          sourceAccount: address,
          signers: [signTransaction],
        },
      )

      const explorerUrl = `https://stellar.expert/explorer/${network}/tx/${result.hash}`
      updateToast(pendingToastId, {
        type: 'success',
        title: 'Sell Confirmed On-Chain',
        message: `Sold ${trimmed} ${tokenSymbol}`,
        txHash: result.hash,
        explorerUrl,
        durationMs: 7000,
      })

      setLastTxHash(result.hash)
      setSuccessMessage(`Sold ${trimmed} ${tokenSymbol} on-chain.`)
      setAmount('')
      setLiveQuote(null)
      setShowConfirmModal(false)
      triggerRefresh()
      fetchBalance()
      onSuccess?.({ amount: trimmed, txHash: result.hash })
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to execute sell'
      updateToast(pendingToastId, {
        type: 'error',
        title: 'Transaction Failed',
        message: msg,
        durationMs: 7000,
      })
      setError(msg)
      setShowConfirmModal(false)
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <>
      <form onSubmit={handleOpenConfirm} className="space-y-3">
        {error && (
          <div
            role="alert"
            className="bg-destructive/10 border border-destructive/20 text-destructive p-2.5 rounded-md text-xs break-words"
          >
            {error}
          </div>
        )}

        {successMessage && (
          <div
            role="status"
            className="bg-success/10 border border-success/20 text-success p-2.5 rounded-md text-xs space-y-1"
          >
            <div>{successMessage}</div>
            {lastTxHash && (
              <a
                href={`https://stellar.expert/explorer/${network}/tx/${lastTxHash}`}
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-mono block truncate"
              >
                View tx on StellarExpert ↗
              </a>
            )}
          </div>
        )}

        <div className="flex justify-between items-center text-xs text-muted-foreground">
          <label htmlFor="sell-amount">Amount ({tokenSymbol})</label>
          <button
            type="button"
            className="text-primary hover:underline"
            onClick={() => setAmount(userBalance)}
          >
            Balance: {userBalance} (Max)
          </button>
        </div>

        <Input
          id="sell-amount"
          type="text"
          inputMode="decimal"
          placeholder="0.0"
          value={amount}
          onChange={handleAmountChange}
          disabled={isSubmitting}
          required
        />

        <div className="text-xs text-muted-foreground flex justify-between">
          <span>Spot price:</span>
          <span className="font-mono text-foreground">{tokenPrice} XLM</span>
        </div>

        <QuotePreview
          type="sell"
          tokenAmount={amount}
          tokenPrice={
            liveQuote && numAmount > 0
              ? (grossPayoutXlm / numAmount).toFixed(7)
              : tokenPrice
          }
          tokenSymbol={tokenSymbol}
          slippagePercent={slippage}
        />

        {!isConnected ? (
          <Button type="button" className="w-full" onClick={connect}>
            Connect Freighter to Sell
          </Button>
        ) : (
          <Button
            type="submit"
            variant="danger"
            className="w-full"
            disabled={isSubmitting || !amount || Number.parseFloat(amount) <= 0}
          >
            Sell {tokenSymbol}
          </Button>
        )}
      </form>

      <TransactionConfirmationModal
        isOpen={showConfirmModal}
        orderDetails={orderDetails}
        isSubmitting={isSubmitting}
        onClose={() => setShowConfirmModal(false)}
        onConfirm={handleExecuteSell}
      />
    </>
  )
}
