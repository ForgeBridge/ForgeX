'use client'

import { useEffect, useState, useCallback } from 'react'
import Link from 'next/link'
import { motion } from 'framer-motion'
import { useWalletStore } from '../../hooks/useWallet'
import { useSoroban } from '../../hooks/useSoroban'
import { Button } from '../../components/ui/Button'
import { TokenAvatar } from '../../components/tokens/TokenAvatar'
import { FACTORY_CONTRACT_ID, SCALE } from '../../lib/constants'

interface OnChainPosition {
  tokenId: string
  curveId: string
  name: string
  symbol: string
  balanceFormatted: string
  currentPriceXlm: string
  valueXlm: number
}

export default function DashboardPage() {
  const {
    isConnected,
    address,
    balance,
    network,
    connect,
    fundTestnet,
    isFunding,
    fetchBalance,
  } = useWalletStore()
  const soroban = useSoroban()

  const [mounted, setMounted] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [positions, setPositions] = useState<OnChainPosition[]>([])

  useEffect(() => {
    setMounted(true)
  }, [])

  const loadPositions = useCallback(async () => {
    if (!address || !isConnected) {
      setPositions([])
      return
    }
    setLoading(true)
    setError(null)
    try {
      const tokens = await soroban.factory(FACTORY_CONTRACT_ID).getAllTokens()
      const results = await Promise.all(
        tokens.map(async (tok) => {
          try {
            const rawBal = await soroban.token(tok.token_id).balanceOf(address)
            const balNum = Number(rawBal)
            if (!Number.isFinite(balNum) || balNum <= 0) return null
            const curve = await soroban.bondingCurve(tok.curve_id).getCurveInfo()
            const divisor = Math.pow(10, tok.decimals || 7)
            const tokensHeld = balNum / divisor
            const priceXlm = Number(curve.price) / SCALE
            return {
              tokenId: tok.token_id,
              curveId: tok.curve_id,
              name: tok.name,
              symbol: tok.symbol,
              balanceFormatted: tokensHeld.toLocaleString('en-US', {
                maximumFractionDigits: 4,
              }),
              currentPriceXlm: priceXlm.toFixed(7),
              valueXlm: tokensHeld * priceXlm,
            } satisfies OnChainPosition
          } catch {
            return null
          }
        }),
      )
      setPositions(results.filter((p): p is OnChainPosition => p !== null))
      await fetchBalance()
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load on-chain positions',
      )
    } finally {
      setLoading(false)
    }
  }, [address, isConnected, soroban, fetchBalance])

  useEffect(() => {
    if (mounted && isConnected && address) {
      loadPositions()
    }
  }, [mounted, isConnected, address, loadPositions])

  if (mounted && !isConnected) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-center max-w-md mx-auto space-y-6"
        >
          <div className="w-14 h-14 bg-muted rounded-full flex items-center justify-center mx-auto border border-border">
            <svg
              className="w-7 h-7 text-muted-foreground"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={1.5}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M21 12a2.25 2.25 0 00-2.25-2.25H15a3 3 0 11-6 0H5.25A2.25 2.25 0 003 12m18 0v6a2.25 2.25 0 01-2.25 2.25H5.25A2.25 2.25 0 013 18v-6m18 0V9M3 12V9m18 0a2.25 2.25 0 00-2.25-2.25H5.25A2.25 2.25 0 003 9m18 0V6a2.25 2.25 0 00-2.25-2.25H5.25A2.25 2.25 0 003 6v3"
              />
            </svg>
          </div>
          <h1 className="font-display text-xl font-extrabold tracking-tight text-foreground">
            Connect Your Freighter Wallet
          </h1>
          <p className="text-sm text-muted-foreground">
            Connect Freighter on Stellar Testnet to view your real on-chain token balances.
          </p>
          <Button onClick={connect}>Connect Freighter</Button>
        </motion.div>
      </div>
    )
  }

  const totalTokenValueXlm = positions.reduce((sum, p) => sum + p.valueXlm, 0)
  const needsFunding =
    network === 'testnet' && (balance === '0' || balance === '0.00')

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-foreground">
            Dashboard
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Live balances read directly from Stellar {network}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {network === 'testnet' && (
            <Button
              size="sm"
              variant={needsFunding ? 'primary' : 'secondary'}
              onClick={fundTestnet}
              disabled={isFunding}
            >
              {isFunding ? 'Funding via Friendbot...' : 'Fund Testnet XLM'}
            </Button>
          )}
          <Button size="sm" variant="secondary" onClick={loadPositions} disabled={loading}>
            {loading ? 'Refreshing...' : 'Refresh'}
          </Button>
          <Link href="/create">
            <Button size="sm">Create Token</Button>
          </Link>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="bg-destructive/10 border border-destructive/20 text-destructive p-3 rounded-md text-sm"
        >
          {error}
        </div>
      )}

      {/* Real On-Chain Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-card rounded-lg border border-border p-5">
          <div className="text-xs text-muted-foreground font-medium mb-1">
            Wallet XLM Balance
          </div>
          <div className="text-2xl font-bold font-mono text-foreground">
            {balance !== null ? `${balance} XLM` : '...'}
          </div>
        </div>
        <div className="bg-card rounded-lg border border-border p-5">
          <div className="text-xs text-muted-foreground font-medium mb-1">
            Token Holdings Value
          </div>
          <div className="text-2xl font-bold font-mono text-foreground">
            {totalTokenValueXlm.toFixed(4)} XLM
          </div>
        </div>
        <div className="bg-card rounded-lg border border-border p-5">
          <div className="text-xs text-muted-foreground font-medium mb-1">
            Active On-Chain Positions
          </div>
          <div className="text-2xl font-bold font-mono text-foreground">
            {positions.length}
          </div>
        </div>
      </div>

      {/* Real On-Chain Positions */}
      <div className="bg-card rounded-lg border border-border">
        <div className="px-5 py-4 border-b border-border flex items-center justify-between">
          <h2 className="text-sm font-semibold text-foreground">On-Chain Token Positions</h2>
          <Link href="/explore" className="text-xs text-primary hover:underline">
            Explore Tokens →
          </Link>
        </div>
        {loading ? (
          <div className="p-8 text-center text-sm text-muted-foreground">
            Querying Soroban contracts for your balances...
          </div>
        ) : positions.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted-foreground space-y-2">
            <p>No ForgeX token balances found for this wallet.</p>
            <Link href="/explore" className="inline-block text-primary underline text-xs">
              Browse live tokens to buy
            </Link>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {positions.map((pos) => (
              <Link
                key={pos.tokenId}
                href={`/token/${pos.tokenId}`}
                className="flex items-center justify-between p-4 hover:bg-muted/50 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <TokenAvatar symbol={pos.symbol} size="sm" />
                  <div>
                    <div className="text-sm font-medium text-foreground">{pos.name}</div>
                    <div className="text-xs text-muted-foreground font-mono">
                      ${pos.symbol} · {pos.currentPriceXlm} XLM
                    </div>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-sm font-mono font-medium text-foreground">
                    {pos.balanceFormatted}
                  </div>
                  <div className="text-xs text-muted-foreground font-mono">
                    ≈ {pos.valueXlm.toFixed(4)} XLM
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
