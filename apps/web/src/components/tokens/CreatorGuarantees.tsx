'use client'

import { FACTORY_CONTRACT_ID } from '../../lib/constants'

export interface CreatorGuaranteesProps {
  /** Token contract ID (when viewing a specific token market). */
  tokenId?: string
  /** Curve contract ID (when viewing a specific token market). */
  curveId?: string
  /** Live on-chain `token.metadata().admin` address. */
  tokenAdmin?: string
  /** Immutable fee in basis points (0..=100). */
  feeRateBps?: number
  /** Live reserve held in the curve (formatted string). */
  reserveFormatted?: string
  /** Live unclaimed fees in the curve (formatted string). */
  adminFeesFormatted?: string
  /** Reserve asset symbol (e.g., "XLM" or "USDC"). */
  reserveSymbol?: string
  /** False when the reserve is an unrecognised contract; withholds the verified badge. */
  isReserveKnown?: boolean
  /** Heading size variant: "hero" on Home, "market" on Token page. */
  size?: 'hero' | 'market'
}

export function CreatorGuarantees({
  tokenId,
  curveId,
  tokenAdmin,
  feeRateBps,
  reserveFormatted,
  adminFeesFormatted,
  reserveSymbol = 'XLM',
  isReserveKnown = true,
  size = 'hero',
}: CreatorGuaranteesProps) {
  const tokenExplorerUrl = `https://stellar.expert/explorer/testnet/contract/${tokenId || FACTORY_CONTRACT_ID}`
  const curveExplorerUrl = `https://stellar.expert/explorer/testnet/contract/${curveId || FACTORY_CONTRACT_ID}`

  const rows = [
    { label: 'Mint more', href: tokenExplorerUrl },
    { label: 'Take your tokens', href: tokenExplorerUrl },
    { label: 'Freeze trading', href: tokenExplorerUrl },
    { label: 'Raise the fee', href: curveExplorerUrl },
  ]

  const isTokenPage = Boolean(tokenId && curveId && tokenAdmin)
  const adminIsCurve = isTokenPage && tokenAdmin === curveId

  const isVerified = adminIsCurve && isReserveKnown

  const strikeSize =
    size === 'hero'
      ? 'text-[26px] sm:text-[32px]'
      : 'text-[22px] sm:text-[24px]'

  return (
    <section aria-label="What the creator cannot do">
      <div className="flex items-center justify-between gap-2 mb-1">
        <h2 className="text-base font-bold text-foreground m-0">
          What the creator cannot do
        </h2>
        {isTokenPage && (
          <span
            className={`text-xs font-mono font-bold px-2 py-0.5 border-2 ${
              isVerified
                ? 'border-foreground bg-card text-foreground'
                : 'border-destructive bg-destructive text-destructive-foreground'
            }`}
          >
            {isVerified
              ? 'Verified on-chain'
              : adminIsCurve
                ? 'Warning: Unknown reserve'
                : 'Warning: External admin'}
          </span>
        )}
      </div>

      <div>
        {rows.map((row) => (
          <div
            key={row.label}
            className="flex items-baseline justify-between gap-3 py-3 border-b border-border"
          >
            <s
              className={`${strikeSize} font-bold leading-tight text-foreground decoration-primary decoration-[4px]`}
            >
              {row.label}
            </s>
            <a
              href={row.href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm font-medium text-foreground hover:text-primary underline underline-offset-4 shrink-0"
            >
              Check on-chain
            </a>
          </div>
        ))}
      </div>

      {isTokenPage && (
        <dl className="mt-4 p-3 border-2 border-foreground bg-card text-xs space-y-2 font-mono">
          <div className="flex flex-col sm:flex-row sm:justify-between gap-1">
            <dt className="text-muted-foreground">Token admin</dt>
            <dd className="text-foreground break-all">
              {tokenAdmin}{' '}
              {adminIsCurve && (
                <span className="font-sans font-bold text-success">
                  (= Curve)
                </span>
              )}
            </dd>
          </div>
          {feeRateBps !== undefined && (
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">Immutable fee</dt>
              <dd className="text-foreground">
                {(feeRateBps / 100).toFixed(2)}% ({feeRateBps} bps, max 1%)
              </dd>
            </div>
          )}
          {reserveFormatted !== undefined && (
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">Reserve held</dt>
              <dd className="text-foreground">
                {reserveFormatted} {reserveSymbol}
                {adminFeesFormatted !== undefined
                  ? ` · Fees: ${adminFeesFormatted} ${reserveSymbol}`
                  : ''}
              </dd>
            </div>
          )}
        </dl>
      )}

      <p className="mt-3 text-sm text-foreground">
        The creator can still buy early and sell later.
      </p>
    </section>
  )
}
