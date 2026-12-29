'use client'

import { useTokenStore } from '../../hooks/useToken'

export interface TickerItem {
  symbol: string
  price: string
  reserve?: string
}

export function TickerBar({ items }: { items?: TickerItem[] }) {
  const storeTokens = useTokenStore((state) => state.tokens)
  const liveItems: TickerItem[] =
    items ??
    storeTokens.map((t) => ({
      symbol: t.symbol,
      price: `${t.price} XLM`,
      reserve: t.reserveXlm,
    }))

  return (
    <div
      aria-label="Live token prices and network status"
      className="overflow-hidden border-b border-border bg-muted/40 py-1.5"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center gap-6 overflow-x-auto text-[11px] font-mono select-none whitespace-nowrap">
        <span className="inline-flex items-center gap-1.5 text-foreground shrink-0">
          <span className="w-1.5 h-1.5 rounded-full bg-success" />
          <span className="text-forge font-bold">STELLAR TESTNET</span>
          <span className="text-muted-foreground">· Unaudited, testnet only</span>
        </span>

        {liveItems.map((item) => (
          <span
            key={item.symbol}
            className="inline-flex items-center gap-2 shrink-0"
          >
            <span className="font-semibold text-foreground">
              ${item.symbol}:
            </span>
            <span className="text-muted-foreground tnum">{item.price}</span>
            {item.reserve && (
              <span className="text-muted-foreground tnum">
                Reserve: {item.reserve}
              </span>
            )}
          </span>
        ))}
      </div>
    </div>
  )
}
