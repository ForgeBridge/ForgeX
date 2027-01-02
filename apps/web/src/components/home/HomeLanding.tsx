'use client'

import { useEffect, useState, useCallback } from 'react'
import Link from 'next/link'
import { CreatorGuarantees } from '../tokens/CreatorGuarantees'
import { useSoroban } from '../../hooks/useSoroban'
import { useWalletStore } from '../../hooks/useWallet'
import { FACTORY_CONTRACT_ID, SCALE } from '../../lib/constants'
import { getKnownReserveSymbol, UNKNOWN_RESERVE_SYMBOL } from '../../lib/reserve'

interface LiveMarketRow {
  tokenId: string
  curveId: string
  name: string
  symbol: string
  price: string
  reserve: string
  reserveSymbol: string
}

export function HomeLanding() {
  const soroban = useSoroban()
  const { isConnected, balance, network, fundTestnet, isFunding } = useWalletStore()
  const [markets, setMarkets] = useState<LiveMarketRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const needsFunding =
    isConnected && network === 'testnet' && (balance === '0' || balance === '0.00')

  const loadMarkets = useCallback(async () => {
    try {
      setError(null)
      const factory = soroban.factory(FACTORY_CONTRACT_ID)
      const tokens = await factory.getTokensPaginated(0, 10)
      const rows = await Promise.all(
        tokens.map(async (t) => {
          try {
            const curve = await soroban.bondingCurve(t.curve_id).getCurveInfo()
            return {
              tokenId: t.token_id,
              curveId: t.curve_id,
              name: t.name,
              symbol: t.symbol,
              price: (Number(curve.price) / SCALE).toFixed(7),
              reserve: (Number(curve.reserve) / SCALE).toLocaleString('en-US', {
                maximumFractionDigits: 4,
              }),
              reserveSymbol: getKnownReserveSymbol(curve.reserve_asset) ?? UNKNOWN_RESERVE_SYMBOL,
            }
          } catch {
            return {
              tokenId: t.token_id,
              curveId: t.curve_id,
              name: t.name,
              symbol: t.symbol,
              price: '—',
              reserve: '—',
              reserveSymbol: 'XLM',
            }
          }
        }),
      )
      setMarkets(rows)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load live markets from Soroban')
    } finally {
      setLoading(false)
    }
  }, [soroban])

  useEffect(() => {
    loadMarkets()
  }, [loadMarkets])

  return (
    <div className="bg-background text-foreground">
      {/* Hero section — matches ForgeX redesign Home board */}
      <div className="max-w-[1180px] mx-auto px-4 sm:px-8 py-10 sm:py-14 flex flex-wrap gap-10 lg:gap-14 items-start">
        <div className="flex-[1_1_520px] space-y-6">
          <h1
            className="m-0 font-extrabold tracking-tight text-foreground leading-[0.95] text-[52px] sm:text-[76px] lg:text-[92px]"
            style={{ fontStretch: '75%' }}
          >
            The creator
            <br />
            gets no keys.
          </h1>

          <p className="text-lg sm:text-[20px] leading-[1.5] max-w-[520px] text-foreground">
            Launch a token on Stellar. Its price follows a fixed curve, and you can
            sell back to that curve while you hold it.
          </p>

          <div className="flex flex-wrap gap-3 pt-1">
            <Link
              href="/explore"
              className="min-h-[48px] px-6 inline-flex items-center justify-center border-2 border-primary bg-primary text-primary-foreground font-bold text-base hover:bg-primary-hover hover:border-primary-hover transition-colors"
            >
              See live markets
            </Link>
            <Link
              href="/create"
              className="min-h-[48px] px-6 inline-flex items-center justify-center border-2 border-foreground bg-transparent text-foreground font-bold text-base hover:border-primary hover:text-primary transition-colors"
            >
              Launch a token
            </Link>
            {needsFunding && (
              <button
                type="button"
                onClick={fundTestnet}
                disabled={isFunding}
                className="min-h-[48px] px-6 inline-flex items-center justify-center border-2 border-foreground bg-card text-foreground font-bold text-base hover:border-primary hover:text-primary transition-colors disabled:opacity-50"
              >
                {isFunding ? 'Funding...' : 'Fund 10,000 Testnet XLM'}
              </button>
            )}
          </div>
        </div>

        <div className="flex-[1_1_340px]">
          <CreatorGuarantees size="hero" />
        </div>
      </div>

      {/* Live markets ledger — real on-chain tokens from Factory */}
      <div className="max-w-[1180px] mx-auto px-4 sm:px-8 pb-14">
        <div className="flex items-baseline justify-between border-b-2 border-foreground pb-2">
          <h2 className="text-base font-bold text-foreground m-0">Live markets</h2>
          <Link
            href="/explore"
            className="text-sm font-medium text-foreground hover:text-primary underline underline-offset-4"
          >
            View all
          </Link>
        </div>

        {loading && (
          <div className="py-8 text-sm text-muted-foreground font-mono">
            Reading live markets from Stellar Testnet factory...
          </div>
        )}

        {!loading && error && (
          <div className="py-6 text-sm text-destructive flex items-center justify-between gap-4 border-b border-border">
            <span>{error}</span>
            <button
              type="button"
              onClick={loadMarkets}
              className="underline font-bold shrink-0"
            >
              Retry
            </button>
          </div>
        )}

        {!loading && !error && markets.length === 0 && (
          <div className="py-8 text-sm text-muted-foreground border-b border-border">
            No tokens launched on this factory yet.{' '}
            <Link href="/create" className="text-foreground font-bold underline">
              Launch the first token
            </Link>
            .
          </div>
        )}

        {!loading && !error && markets.length > 0 && (
          <div>
            {markets.map((m) => (
              <Link
                key={m.tokenId}
                href={`/token/${m.tokenId}`}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4 py-[18px] border-b border-border text-foreground hover:text-primary transition-colors group"
              >
                <span className="flex items-baseline gap-2">
                  <b className="text-[20px] font-extrabold">{m.name}</b>
                  <span className="text-sm font-mono text-muted-foreground group-hover:text-primary">
                    ${m.symbol}
                  </span>
                </span>
                <span className="flex items-center justify-between sm:justify-end gap-6 text-sm sm:text-base font-mono">
                  <span>
                    {m.price} {m.reserveSymbol}
                  </span>
                  <span className="text-muted-foreground group-hover:text-primary">
                    {m.reserve} {m.reserveSymbol} held
                  </span>
                </span>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
