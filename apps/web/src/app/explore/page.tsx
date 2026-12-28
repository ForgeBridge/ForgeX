'use client'

import Link from 'next/link'
import { motion } from 'framer-motion'
import { TokenFeed } from '../../components/tokens/TokenFeed'
import { Button } from '../../components/ui/Button'
import { useWalletStore } from '../../hooks/useWallet'

export default function ExplorePage() {
  const { isConnected, isConnecting, balance, network, connect, fundTestnet, isFunding } =
    useWalletStore()
  const needsFunding =
    isConnected && network === 'testnet' && (balance === '0' || balance === '0.00')

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
          <div>
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-foreground">
              Explore Tokens
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              Non-ruggable constant-product bonding curves on Stellar Testnet (unaudited, testnet only).
            </p>
          </div>
          <Link href="/create" className="self-start sm:self-auto">
            <Button size="sm">Create Token</Button>
          </Link>
        </div>

        {/* Guided Testnet Quickstart (no docs needed, mobile friendly) */}
        {(!isConnected || needsFunding) && (
          <div className="mb-6 rounded-lg border border-border bg-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1 text-xs sm:text-sm">
              <div className="font-semibold text-foreground">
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
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!isConnected ? (
                <>
                  <Button size="sm" onClick={connect} disabled={isConnecting}>
                    {isConnecting ? 'Connecting...' : 'Connect Freighter'}
                  </Button>
                  <a
                    href="https://www.freighter.app/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-primary underline px-2 py-2"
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
      </motion.div>
    </div>
  )
}
