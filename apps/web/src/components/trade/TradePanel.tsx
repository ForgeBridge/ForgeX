'use client'

import { useState } from 'react'
import { BuyForm } from './BuyForm'
import { SellForm } from './SellForm'
import { SlippageTolerance } from './SlippageTolerance'
import { RiskDisclaimer } from '../common/RiskDisclaimer'
import { useWalletStore } from '../../hooks/useWallet'

export interface TradePanelProps {
  curveContractId?: string
  tokenSymbol?: string
  tokenDecimals?: number
  tokenPrice?: string
  userBalance?: string
  reserveSymbol?: string
  onTradeSuccess?: (result: { type: 'buy' | 'sell'; amount: string }) => void
}

export function TradePanel({
  curveContractId,
  tokenSymbol = 'TOKEN',
  tokenDecimals = 7,
  tokenPrice = '0.0001',
  userBalance = '0',
  onTradeSuccess,
}: TradePanelProps) {
  const [activeTab, setActiveTab] = useState<'buy' | 'sell'>('buy')
  const { isConnected, connect } = useWalletStore()

  return (
    <div className="bg-card border-2 border-foreground p-5 space-y-4">
      {!isConnected && (
        <div className="bg-muted border border-border p-3 text-xs text-foreground flex items-center justify-between gap-2">
          <span>Connect wallet to trade ${tokenSymbol}</span>
          <button
            type="button"
            onClick={connect}
            className="font-bold text-primary hover:underline shrink-0"
          >
            Connect wallet
          </button>
        </div>
      )}

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('buy')}
          className={`flex-1 min-h-[48px] px-4 text-base font-bold border-2 transition-colors cursor-pointer ${
            activeTab === 'buy'
              ? 'bg-primary border-primary text-primary-foreground'
              : 'bg-transparent border-foreground text-foreground hover:border-primary hover:text-primary'
          }`}
        >
          Buy
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('sell')}
          className={`flex-1 min-h-[48px] px-4 text-base font-bold border-2 transition-colors cursor-pointer ${
            activeTab === 'sell'
              ? 'bg-primary border-primary text-primary-foreground'
              : 'bg-transparent border-foreground text-foreground hover:border-primary hover:text-primary'
          }`}
        >
          Sell
        </button>
      </div>

      {activeTab === 'buy' ? (
        <BuyForm
          curveContractId={curveContractId}
          tokenSymbol={tokenSymbol}
          tokenDecimals={tokenDecimals}
          tokenPrice={tokenPrice}
          onSuccess={(res) =>
            onTradeSuccess?.({ type: 'buy', amount: res.amount })
          }
        />
      ) : (
        <SellForm
          curveContractId={curveContractId}
          tokenSymbol={tokenSymbol}
          tokenDecimals={tokenDecimals}
          tokenPrice={tokenPrice}
          userBalance={userBalance}
          onSuccess={(res) =>
            onTradeSuccess?.({ type: 'sell', amount: res.amount })
          }
        />
      )}

      <div className="pt-3 border-t border-border space-y-3">
        <SlippageTolerance />
        <RiskDisclaimer />
      </div>
    </div>
  )
}
