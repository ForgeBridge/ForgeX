'use client'

import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { motion } from 'framer-motion'
import { PriceChart } from '../../../components/trade/PriceChart'
import { TradePanel } from '../../../components/trade/TradePanel'
import { PageLoader } from '../../../components/ui/PageLoader'
import { ErrorView } from '../../../components/ui/ErrorView'
import { EmptyState } from '../../../components/ui/EmptyState'
import { TokenDetailHeader } from '../../../components/tokens/TokenDetailHeader'
import { TokenStatsRow } from '../../../components/tokens/TokenStatsRow'
import type { TokenStats } from '../../../components/tokens/TokenStatsRow'
import { usePolling } from '../../../hooks/usePolling'
import { useWalletStore } from '../../../hooks/useWallet'
import { useSoroban } from '../../../hooks/useSoroban'
import { useTradeStore } from '../../../hooks/useBondingCurve'
import { FACTORY_CONTRACT_ID, SCALE } from '../../../lib/constants'

interface OnChainTokenState {
  name: string
  symbol: string
  decimals: number
  tokenId: string
  curveId: string
  creator: string
  createdAt: number
  description?: string
  imageUri?: string
  tokenAdmin: string
  feeRateBps: number
  reserveAsset: string
  reserveXlm: string
  adminFeesXlm: string
  userTokenBalance: string
  stats: TokenStats
}

export default function TokenDetailPage() {
  const params = useParams()
  const tokenId = (params?.id as string) || ''
  const { address, fetchBalance, network } = useWalletStore()
  const soroban = useSoroban()
  const refreshCounter = useTradeStore((state) => state.refreshCounter)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [tokenData, setTokenData] = useState<OnChainTokenState | null>(null)

  const fetchTokenData = useCallback(async () => {
    try {
      if (!tokenId) throw new Error('Token ID is required')
      if (!/^C[A-Z0-9]{55}$/.test(tokenId)) {
        throw new Error(`Invalid Soroban token contract ID: ${tokenId}`)
      }

      const info = await soroban.factory(FACTORY_CONTRACT_ID).getToken(tokenId)
      if (!info.token_id || !info.curve_id) {
        setTokenData(null)
        setError(null)
        return
      }

      const [curveInfo, tokenMeta, userBalRaw] = await Promise.all([
        soroban.bondingCurve(info.curve_id).getCurveInfo(),
        soroban.token(info.token_id).metadata(),
        address
          ? soroban.token(info.token_id).balanceOf(address).catch(() => '0')
          : Promise.resolve('0'),
      ])

      const divisor = Math.pow(10, info.decimals || 7)
      const priceXlm = (Number(curveInfo.price) / SCALE).toFixed(7)
      const marketCapXlm = (Number(curveInfo.market_cap) / SCALE).toLocaleString(
        'en-US',
        { maximumFractionDigits: 4 },
      )
      const reserveXlm = (Number(curveInfo.reserve) / SCALE).toLocaleString(
        'en-US',
        { maximumFractionDigits: 4 },
      )
      const adminFeesXlm = (Number(curveInfo.admin_fees) / SCALE).toLocaleString(
        'en-US',
        { maximumFractionDigits: 6 },
      )
      const totalSupplyWhole = (Number(info.max_supply) / divisor).toLocaleString(
        'en-US',
        { maximumFractionDigits: 0 },
      )
      const circulatingWhole = (
        Number(curveInfo.tokens_sold) / divisor
      ).toLocaleString('en-US', { maximumFractionDigits: 2 })
      const userTokenBalance = (Number(userBalRaw) / divisor).toString()

      setTokenData({
        name: info.name,
        symbol: info.symbol,
        decimals: info.decimals,
        tokenId: info.token_id,
        curveId: info.curve_id,
        creator: info.creator,
        createdAt: info.created_at,
        description: info.description || undefined,
        imageUri: info.image_uri || undefined,
        tokenAdmin: tokenMeta.admin,
        feeRateBps: Number(curveInfo.fee_rate),
        reserveAsset: curveInfo.reserve_asset,
        reserveXlm,
        adminFeesXlm,
        userTokenBalance,
        stats: {
          price: priceXlm,
          marketCap: marketCapXlm,
          reserveBalance: reserveXlm,
          totalSupply: totalSupplyWhole,
          circulatingSupply: circulatingWhole,
          graduationThreshold: '8,000',
        },
      })
      setError(null)
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Failed to fetch on-chain token data',
      )
    } finally {
      setLoading(false)
    }
  }, [tokenId, soroban, address])

  const { refresh, isPolling } = usePolling(
    useCallback(async () => {
      await Promise.all([fetchTokenData(), fetchBalance()])
    }, [fetchTokenData, fetchBalance]),
    { intervalMs: 8000, pauseOnHidden: true, immediate: true },
  )

  useEffect(() => {
    if (refreshCounter > 0) fetchTokenData()
  }, [refreshCounter, fetchTokenData])

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <PageLoader message="Reading token & curve state from Soroban..." />
      </div>
    )
  }

  if (error) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <ErrorView
          title="Failed to load token"
          message={error}
          onRetry={refresh}
          retryLabel="Retry"
        />
      </div>
    )
  }

  if (!tokenData) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <EmptyState
          title="Token Not Found"
          description={`No token registered on the factory matching "${tokenId}".`}
          actionLabel="Explore Tokens"
          actionHref="/explore"
        />
      </div>
    )
  }

  const adminIsCurve = tokenData.tokenAdmin === tokenData.curveId

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
      >
        <TokenDetailHeader
          metadata={tokenData}
          network={network}
          isLive={isPolling}
        />
      </motion.div>

      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, delay: 0.05 }}
      >
        <TokenStatsRow stats={tokenData.stats} />
      </motion.div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 space-y-5">
          {/* On-Chain Creator Powers Verification Panel */}
          <div className="bg-card rounded-lg border border-border p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-foreground">
                Creator Powers (Read Live From Chain)
              </h2>
              <span
                className={`text-xs font-mono px-2 py-0.5 rounded border ${
                  adminIsCurve
                    ? 'bg-success/10 text-success border-success/30'
                    : 'bg-destructive/10 text-destructive border-destructive/30'
                }`}
              >
                {adminIsCurve ? 'Verified Non-Ruggable' : 'Warning: External Admin'}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="bg-muted/40 rounded-md p-3 border border-border/60 space-y-1">
                <div className="text-muted-foreground">Token Admin</div>
                <div className="font-mono text-foreground break-all">
                  {tokenData.tokenAdmin}
                </div>
                <div className="text-[11px] text-success">
                  {adminIsCurve
                    ? 'Matches bonding curve — creator cannot mint, seize, pause, freeze, or upgrade.'
                    : 'Does not match curve contract.'}
                </div>
              </div>
              <div className="bg-muted/40 rounded-md p-3 border border-border/60 space-y-1">
                <div className="text-muted-foreground">Immutable Fee & Reserve</div>
                <div className="font-mono text-foreground">
                  Fee: {(tokenData.feeRateBps / 100).toFixed(2)}% ({tokenData.feeRateBps}{' '}
                  bps, max 1%)
                </div>
                <div className="font-mono text-foreground">
                  Reserve: {tokenData.reserveXlm} XLM · Unclaimed fees:{' '}
                  {tokenData.adminFeesXlm} XLM
                </div>
                <div className="text-[11px] text-muted-foreground">
                  Selling is always enabled; fees cannot be raised after launch.
                </div>
              </div>
            </div>
          </div>

          <PriceChart
            symbol={tokenData.symbol}
            currentPrice={tokenData.stats.price}
          />
        </div>

        <div className="lg:col-span-1">
          <TradePanel
            curveContractId={tokenData.curveId}
            tokenSymbol={tokenData.symbol}
            tokenDecimals={tokenData.decimals}
            tokenPrice={tokenData.stats.price}
            userBalance={tokenData.userTokenBalance}
            onTradeSuccess={fetchTokenData}
          />
        </div>
      </div>
    </div>
  )
}
