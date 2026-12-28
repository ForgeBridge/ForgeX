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

export interface BuyFormProps {
  curveContractId?: string
  tokenSymbol?: string
  tokenDecimals?: number
  tokenPrice?: string
  onSuccess?: (result: { amount: string; txHash: string }) => void
}

export function BuyForm({
  curveContractId,
  tokenSymbol = 'TOKEN',
  tokenDecimals = 7,
  tokenPrice = '0',
  onSuccess,
}: BuyFormProps) {
  const [amount, setAmount] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [showConfirmModal, setShowConfirmModal] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [lastTxHash, setLastTxHash] = useState<string | null>(null)
  const [liveQuote, setLiveQuote] = useState<{ costStroops: bigint; feeStroops: bigint } | null>(
    null,
  )

  const { isConnected, address, balance, connect, network, signTransaction, fetchBalance } =
    useWalletStore()
  const { addToast, updateToast } = useToastStore()
  const soroban = useSoroban()
  const slippage = useTradeStore((state) => state.slippage)
  const triggerRefresh = useTradeStore((state) => state.triggerRefresh)

  // Query live on-chain quote whenever amount changes.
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
        const q = await soroban.bondingCurve(curveContractId).quoteBuy(baseUnits)
        if (!cancelled) {
          setLiveQuote({
            costStroops: BigInt(q.cost),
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
  const estimatedCostXlm = liveQuote
    ? Number(liveQuote.costStroops) / STROOPS_PER_XLM
    : numAmount * unitPrice
  const estimatedFeeXlm = liveQuote
    ? Number(liveQuote.feeStroops) / STROOPS_PER_XLM
    : estimatedCostXlm * 0.01
  const totalOwedXlm = estimatedCostXlm + estimatedFeeXlm
  const maxCostXlm = totalOwedXlm * (1 + slippage / 100)

  const orderDetails: OrderDetails | null = address
    ? {
        type: 'buy',
        tokenSymbol,
        tokenAmount: amount,
        estimatedCostOrPayout: estimatedCostXlm.toFixed(6),
        minReceivedOrMaxCost: maxCostXlm.toFixed(6),
        fee: estimatedFeeXlm.toFixed(6),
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
      maxDecimals: tokenDecimals,
      tokenSymbol,
    })

    if (!validation.isValid) {
      setError(validation.error || 'Invalid amount')
      return
    }

    if (balance !== null) {
      const balanceNum = Number.parseFloat(balance)
      if (!Number.isNaN(balanceNum) && maxCostXlm > balanceNum) {
        setError(
          `Insufficient XLM (need ~${maxCostXlm.toFixed(4)} XLM, have ${balanceNum} XLM)`,
        )
        return
      }
    }

    setShowConfirmModal(true)
  }

  const handleExecuteBuy = async () => {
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
      title: 'Submitting Buy Order',
      message: `Purchasing ${trimmed} ${tokenSymbol} on Stellar ${network}...`,
    })

    try {
      const amountInBaseUnits = parseTokenAmount(trimmed, tokenDecimals).toString()
      const curveClient = soroban.bondingCurve(curveContractId)

      // Refresh exact on-chain quote right before building the transaction.
      const quote = await curveClient.quoteBuy(amountInBaseUnits)
      const owedStroops = BigInt(quote.cost) + BigInt(quote.fee)
      const slippageBps = BigInt(Math.max(0, Math.round(slippage * 100)))
      const maxCostStroops =
        owedStroops + (owedStroops * slippageBps + 9_999n) / 10_000n
      const deadline = Math.floor(Date.now() / 1000) + 600

      const result = await curveClient.buy(
        address,
        amountInBaseUnits,
        maxCostStroops.toString(),
        deadline,
        {
          sourceAccount: address,
          signers: [signTransaction],
        },
      )

      const explorerUrl = `https://stellar.expert/explorer/${network}/tx/${result.hash}`
      updateToast(pendingToastId, {
        type: 'success',
        title: 'Buy Confirmed On-Chain',
        message: `Purchased ${trimmed} ${tokenSymbol}`,
        txHash: result.hash,
        explorerUrl,
        durationMs: 7000,
      })

      setLastTxHash(result.hash)
      setSuccessMessage(`Purchased ${trimmed} ${tokenSymbol} on-chain.`)
      setAmount('')
      setLiveQuote(null)
      setShowConfirmModal(false)
      triggerRefresh()
      fetchBalance()
      onSuccess?.({ amount: trimmed, txHash: result.hash })
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to execute buy'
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

        <Input
          label={`Amount (${tokenSymbol})`}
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
          type="buy"
          tokenAmount={amount}
          tokenPrice={
            liveQuote && numAmount > 0
              ? (estimatedCostXlm / numAmount).toFixed(7)
              : tokenPrice
          }
          tokenSymbol={tokenSymbol}
          slippagePercent={slippage}
        />

        {!isConnected ? (
          <Button type="button" className="w-full" onClick={connect}>
            Connect Freighter to Buy
          </Button>
        ) : (
          <Button
            type="submit"
            className="w-full bg-success text-white hover:bg-success/90"
            disabled={isSubmitting || !amount || Number.parseFloat(amount) <= 0}
          >
            Buy {tokenSymbol}
          </Button>
        )}
      </form>

      <TransactionConfirmationModal
        isOpen={showConfirmModal}
        orderDetails={orderDetails}
        isSubmitting={isSubmitting}
        onClose={() => setShowConfirmModal(false)}
        onConfirm={handleExecuteBuy}
      />
    </>
  )
}
