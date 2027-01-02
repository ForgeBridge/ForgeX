'use client'

import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { BondingCurveSvg } from '../../../components/trade/BondingCurveSvg'
import { TradePanel } from '../../../components/trade/TradePanel'
import { CreatorGuarantees } from '../../../components/tokens/CreatorGuarantees'
import { PageLoader } from '../../../components/ui/PageLoader'
import { ErrorView } from '../../../components/ui/ErrorView'
import { EmptyState } from '../../../components/ui/EmptyState'
import { usePolling } from '../../../hooks/usePolling'
import { useWalletStore } from '../../../hooks/useWallet'
import { useSoroban } from '../../../hooks/useSoroban'
import { useTradeStore } from '../../../hooks/useBondingCurve'
import { CURVE_DEFAULTS, FACTORY_CONTRACT_ID, SCALE } from '../../../lib/constants'
import { getKnownReserveSymbol, UNKNOWN_RESERVE_SYMBOL } from '../../../lib/reserve'

interface OnChainTokenState {
  name: string
  symbol: string
  decimals: number
  tokenId: string
  curveId: string
  creator: string
  createdAt: number
  description?: string
  tokenAdmin: string
  feeRateBps: number
  reserveAsset: string
  reserveSymbol: string
  isReserveKnown: boolean
  priceFormatted: string
  reserveFormatted: string
  adminFeesFormatted: string
  circulatingWhole: string
  totalSupplyWhole: string
  tokensSoldRaw: bigint
  virtualReserveRaw: bigint
  virtualTokenReserveRaw: bigint
  curveSupplyRaw: bigint
  userTokenBalance: string
}

function UnknownReserveWarning({ reserveAsset }: { reserveAsset: string }) {
  return (
    <div
      role="alert"
      className="border-2 border-destructive bg-card p-5 space-y-2 text-sm text-foreground"
    >
      <p className="font-bold text-destructive">Trading disabled: unknown reserve asset</p>
      <p>
        This market does not use XLM or USDC. Its reserve is an unrecognised contract
        that could take other assets from your wallet when you sign a trade.
      </p>
      <p className="font-mono text-xs break-all">{reserveAsset || 'No reserve reported'}</p>
    </div>
  )
}

export default function TokenDetailPage() {
  const params = useParams()
  const tokenId = (params?.id as string) || ''
  const { address, fetchBalance } = useWalletStore()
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

      const knownReserveSymbol = getKnownReserveSymbol(curveInfo.reserve_asset)
      const divisor = Math.pow(10, info.decimals || 7)
      const priceFormatted = (Number(curveInfo.price) / SCALE).toFixed(7)
      const reserveFormatted = (Number(curveInfo.reserve) / SCALE).toLocaleString(
        'en-US',
        { maximumFractionDigits: 4 },
      )
      const adminFeesFormatted = (Number(curveInfo.admin_fees) / SCALE).toLocaleString(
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
        tokenAdmin: tokenMeta.admin,
        feeRateBps: Number(curveInfo.fee_rate),
        reserveAsset: curveInfo.reserve_asset,
        reserveSymbol: knownReserveSymbol ?? UNKNOWN_RESERVE_SYMBOL,
        isReserveKnown: knownReserveSymbol !== null,
        priceFormatted,
        reserveFormatted,
        adminFeesFormatted,
        circulatingWhole,
        totalSupplyWhole,
        tokensSoldRaw: BigInt(curveInfo.tokens_sold || '0'),
        virtualReserveRaw: CURVE_DEFAULTS.virtualXlmReserve,
        virtualTokenReserveRaw: CURVE_DEFAULTS.virtualTokenReserve,
        curveSupplyRaw: CURVE_DEFAULTS.curveSupply,
        userTokenBalance,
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

  const { refresh } = usePolling(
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
      <div className="max-w-[1180px] mx-auto px-4 sm:px-8 py-12">
        <PageLoader message="Reading token & curve state from Soroban..." />
      </div>
    )
  }

  if (error) {
    return (
      <div className="max-w-[1180px] mx-auto px-4 sm:px-8 py-12">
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
      <div className="max-w-[1180px] mx-auto px-4 sm:px-8 py-12">
        <EmptyState
          title="Token Not Found"
          description={`No token registered on the factory matching "${tokenId}".`}
          actionLabel="See live markets"
          actionHref="/explore"
        />
      </div>
    )
  }

  return (
    <div className="max-w-[1180px] mx-auto px-4 sm:px-8 py-6 sm:py-8">
      {/* Desktop: 2-column layout (Token market). Mobile: Name -> Curve -> Trade -> Creator Guarantees (Token, phone). */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-6 lg:gap-10 items-start">
        {/* Title + Live Curve */}
        <div className="space-y-5">
          <div>
            <div className="flex flex-wrap items-baseline gap-3">
              <h1
                className="m-0 font-extrabold text-foreground leading-none text-[40px] sm:text-[64px]"
                style={{ fontStretch: '70%' }}
              >
                {tokenData.name}
              </h1>
              <span className="text-lg font-mono font-bold text-muted-foreground">
                ${tokenData.symbol}
              </span>
            </div>
            <p className="mt-2 text-base sm:text-[20px] font-mono text-foreground">
              {tokenData.priceFormatted} {tokenData.reserveSymbol} each,{' '}
              {tokenData.reserveFormatted} {tokenData.reserveSymbol} in reserve
            </p>
            {tokenData.description && (
              <p className="mt-2 text-sm text-muted-foreground max-w-xl">
                {tokenData.description}
              </p>
            )}
          </div>

          <BondingCurveSvg
            virtualReserve={tokenData.virtualReserveRaw}
            virtualTokenReserve={tokenData.virtualTokenReserveRaw}
            curveSupply={tokenData.curveSupplyRaw}
            tokensSold={tokenData.tokensSoldRaw}
            reserveSymbol={tokenData.reserveSymbol}
          />

          {/* Mobile Trade Panel (matches "Token, phone" order: Curve -> Trade -> Creator Guarantees) */}
          <div className="lg:hidden">
            {tokenData.isReserveKnown ? (
              <TradePanel
                curveContractId={tokenData.curveId}
                tokenSymbol={tokenData.symbol}
                tokenDecimals={tokenData.decimals}
                tokenPrice={tokenData.priceFormatted}
                userBalance={tokenData.userTokenBalance}
                reserveSymbol={tokenData.reserveSymbol}
                onTradeSuccess={() => {
                  fetchTokenData()
                  fetchBalance()
                }}
              />
            ) : (
              <UnknownReserveWarning reserveAsset={tokenData.reserveAsset} />
            )}
          </div>

          {/* On-Chain Creator Guarantees Panel */}
          <CreatorGuarantees
            tokenId={tokenData.tokenId}
            curveId={tokenData.curveId}
            tokenAdmin={tokenData.tokenAdmin}
            feeRateBps={tokenData.feeRateBps}
            reserveFormatted={tokenData.reserveFormatted}
            adminFeesFormatted={tokenData.adminFeesFormatted}
            reserveSymbol={tokenData.reserveSymbol}
            isReserveKnown={tokenData.isReserveKnown}
            size="market"
          />

          {/* Compact On-Chain Contract Metadata */}
          <div className="pt-4 border-t border-border text-xs font-mono text-muted-foreground flex flex-wrap gap-x-6 gap-y-2">
            <span>
              Sold: {tokenData.circulatingWhole} / {tokenData.totalSupplyWhole}{' '}
              {tokenData.symbol}
            </span>
            <a
              href={`https://stellar.expert/explorer/testnet/contract/${tokenData.tokenId}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-foreground hover:text-primary underline"
            >
              Token contract ↗
            </a>
            <a
              href={`https://stellar.expert/explorer/testnet/contract/${tokenData.curveId}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-foreground hover:text-primary underline"
            >
              Curve contract ↗
            </a>
          </div>
        </div>

        {/* Desktop Sticky Trade Panel */}
        <div className="hidden lg:block lg:sticky lg:top-24">
          {tokenData.isReserveKnown ? (
            <TradePanel
              curveContractId={tokenData.curveId}
              tokenSymbol={tokenData.symbol}
              tokenDecimals={tokenData.decimals}
              tokenPrice={tokenData.priceFormatted}
              userBalance={tokenData.userTokenBalance}
              reserveSymbol={tokenData.reserveSymbol}
              onTradeSuccess={() => {
                fetchTokenData()
                fetchBalance()
              }}
            />
          ) : (
            <UnknownReserveWarning reserveAsset={tokenData.reserveAsset} />
          )}
        </div>
      </div>
    </div>
  )
}
