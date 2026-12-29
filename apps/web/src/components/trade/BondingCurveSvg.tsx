'use client'

import { useMemo } from 'react'

export interface BondingCurveSvgProps {
  /** Virtual reserve in base units (e.g. stroops). */
  virtualReserve: bigint
  /** Virtual token reserve in base units. */
  virtualTokenReserve: bigint
  /** Maximum curve supply in base units. */
  curveSupply: bigint
  /** Current tokens sold on-chain in base units. */
  tokensSold: bigint
  /** Optional preview delta in base units (positive for buy, negative for sell). */
  previewDelta?: bigint
  /** Reserve asset symbol (e.g. "XLM" or "USDC"). */
  reserveSymbol?: string
}

/**
 * Renders the exact constant-product bonding curve P(s) = (X0 * Y0) / (Y0 - s)^2
 * directly from live on-chain parameters. Zero mock or synthetic time-series data.
 */
export function BondingCurveSvg({
  virtualReserve,
  virtualTokenReserve,
  curveSupply,
  tokensSold,
  previewDelta = 0n,
  reserveSymbol = 'XLM',
}: BondingCurveSvgProps) {
  const { curvePath, shadedPath, dotX, dotY, hasShaded } = useMemo(() => {
    const W = 720
    const H = 300
    const topPad = 30
    const bottomY = 300
    const usableH = bottomY - topPad

    const x0 = Number(virtualReserve)
    const y0 = Number(virtualTokenReserve)
    const cap = Number(curveSupply)
    const sold = Math.max(0, Math.min(Number(tokensSold), cap))

    if (x0 <= 0 || y0 <= 0 || cap <= 0 || cap >= y0) {
      return {
        curvePath: `M0 ${bottomY - 10} L${W} ${topPad}`,
        shadedPath: '',
        dotX: 0,
        dotY: bottomY - 10,
        hasShaded: false,
      }
    }

    const priceAt = (s: number) => (x0 * y0) / ((y0 - s) * (y0 - s))
    const pMin = priceAt(0)
    const pMax = priceAt(cap)
    const pSpan = Math.max(pMax - pMin, 1e-12)

    const toX = (s: number) => (s / cap) * W
    const toY = (s: number) => bottomY - ((priceAt(s) - pMin) / pSpan) * usableH

    const steps = 60
    const pts: string[] = []
    for (let i = 0; i <= steps; i++) {
      const s = (cap * i) / steps
      pts.push(`${i === 0 ? 'M' : 'L'}${toX(s).toFixed(1)} ${toY(s).toFixed(1)}`)
    }

    const currentX = toX(sold)
    const currentY = toY(sold)

    // Shade the user's active trade integral, or a 10% reference slice ahead of current sold
    // so the integral relationship ("area = what you pay") is immediately legible.
    const delta = Number(previewDelta)
    let startS = sold
    let endS = sold
    if (delta > 0) {
      startS = sold
      endS = Math.min(cap, sold + delta)
    } else if (delta < 0) {
      startS = Math.max(0, sold + delta)
      endS = sold
    } else {
      startS = sold
      endS = Math.min(cap, sold + cap * 0.12)
    }

    let area = ''
    if (endS > startS) {
      const sliceSteps = 16
      const slicePts: string[] = []
      for (let i = 0; i <= sliceSteps; i++) {
        const s = startS + ((endS - startS) * i) / sliceSteps
        slicePts.push(`${i === 0 ? 'M' : 'L'}${toX(s).toFixed(1)} ${toY(s).toFixed(1)}`)
      }
      area = `${slicePts.join(' ')} L${toX(endS).toFixed(1)} ${bottomY} L${toX(startS).toFixed(1)} ${bottomY} Z`
    }

    return {
      curvePath: pts.join(' '),
      shadedPath: area,
      dotX: currentX,
      dotY: currentY,
      hasShaded: Boolean(area),
    }
  }, [virtualReserve, virtualTokenReserve, curveSupply, tokensSold, previewDelta])

  return (
    <figure className="m-0">
      <svg
        viewBox="0 0 720 324"
        className="w-full h-auto block"
        role="img"
        aria-label={`Constant-product price curve in ${reserveSymbol} with purchase area shaded`}
      >
        {hasShaded && (
          <path d={shadedPath} fill="var(--primary)" fillOpacity={0.9} />
        )}
        <path
          d={curvePath}
          fill="none"
          stroke="var(--foreground)"
          strokeWidth={4}
        />
        <path
          d="M0 300H720"
          stroke="var(--foreground)"
          strokeWidth={2}
        />
        <circle cx={dotX} cy={dotY} r={7} fill="var(--foreground)" />
        <text
          x={Math.min(Math.max(dotX + 18, 12), 400)}
          y={284}
          fontSize={15}
          fontWeight={600}
          fill="var(--foreground)"
        >
          {previewDelta < 0n
            ? 'Your sell: the area is what you receive'
            : 'Your buy: the area is what you pay'}
        </text>
        <text x={0} y={320} fontSize={14} fill="var(--foreground)">
          Tokens sold
        </text>
        <text x={0} y={18} fontSize={14} fill="var(--foreground)">
          Price in {reserveSymbol}
        </text>
      </svg>
    </figure>
  )
}
