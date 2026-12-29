'use client'

import Link from 'next/link'
import { TokenFeed } from '../../components/tokens/TokenFeed'
import { Button } from '../../components/ui/Button'
import { useWalletStore } from '../../hooks/useWallet'

export default function ExplorePage() {
  const { isConnected, isConnecting, balance, network, connect, fundTestnet, isFunding } =
    useWalletStore()
  const needsFunding =
    isConnected && network === 'testnet' && (balance === '0' || balance === '0.00')

  return (
    <div className="max-w-[1180px] mx-auto px-4 sm:px-8 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b-2 border-foreground pb-4">
        <div>
          <h1
            className="font-extrabold tracking-tight text-foreground text-4xl sm:text-5xl leading-none"
            style={{ fontStretch: '75%' }}
          >
            Live Markets
          </h1>
          <p className="text-sm sm:text-base text-muted-foreground mt-2">
            Non-ruggable constant-product bonding curves on Stellar Testnet (unaudited, testnet only).
          </p>
        </div>
        <Link href="/create" className="self-start sm:self-auto">
          <Button size="md">Launch a token</Button>
        </Link>
      </div>

      {/* Guided Testnet Quickstart (no docs needed, mobile friendly) */}
      {(!isConnected || needsFunding) && (
        <div className="border-2 border-foreground bg-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 text-sm">
            <div className="font-bold text-foreground">
              {!isConnected
                ? 'Start in 30 seconds on Stellar Testnet'
                : 'Your Testnet wallet has 0 XLM'}
            </div>
            <p className="text-muted-foreground">
              {!isConnected
                ? '1. Connect Freighter (set to Testnet) · 2. Fund free Testnet XLM · 3. Launch or trade any token.'
                : 'Click below to request 10,000 free Testnet XLM from Stellar Friendbot.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {!isConnected ? (
              <>
                <Button size="sm" onClick={connect} disabled={isConnecting}>
                  {isConnecting ? 'Connecting...' : 'Connect wallet'}
                </Button>
                <a
                  href="https://www.freighter.app/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm font-bold text-foreground hover:text-primary underline underline-offset-4 px-2 py-2"
                >
                  Get Freighter ↗
                </a>
              </>
            ) : (
              <Button size="sm" onClick={fundTestnet} disabled={isFunding}>
                {isFunding ? 'Funding...' : 'Fund 10,000 Testnet XLM'}
              </Button>
            )}
          </div>
        </div>
      )}

      <TokenFeed pageSize={12} />
    </div>
  )
}
