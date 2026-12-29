'use client'

import Link from 'next/link'

export function SiteFooter() {
  return (
    <footer className="border-t-2 border-foreground bg-background py-6">
      <div className="max-w-[1180px] mx-auto px-4 sm:px-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-sm">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-extrabold tracking-[0.12em] uppercase text-foreground">
            FORGEX
          </span>
          <span className="text-muted-foreground">
            Unaudited, Stellar Testnet only. Open-source Soroban bonding curves.
          </span>
        </div>
        <div className="flex items-center gap-5 font-medium">
          <Link href="/explore" className="text-foreground hover:text-primary underline underline-offset-4">
            Live markets
          </Link>
          <Link href="/create" className="text-foreground hover:text-primary underline underline-offset-4">
            Launch
          </Link>
          <a
            href="https://github.com/ForgeBridge/ForgeX"
            target="_blank"
            rel="noopener noreferrer"
            className="text-foreground hover:text-primary underline underline-offset-4"
          >
            GitHub
          </a>
        </div>
      </div>
    </footer>
  )
}
