'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { WalletConnect } from '../wallet/WalletConnect'

const navLinks = [
  { href: '/explore', label: 'Markets' },
  { href: '/create', label: 'Launch' },
  { href: '/dashboard', label: 'Dashboard' },
]

export function Header() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const pathname = usePathname()

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false)
    }
    if (mobileMenuOpen) {
      document.addEventListener('keydown', handleKeyDown)
      document.body.style.overflow = 'hidden'
    }
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = ''
    }
  }, [mobileMenuOpen])

  useEffect(() => {
    setMobileMenuOpen(false)
  }, [pathname])

  return (
    <header className="sticky top-0 z-40 border-b-2 border-foreground bg-background">
      <div className="max-w-[1180px] mx-auto px-4 sm:px-8 py-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-6">
          <Link
            href="/"
            className="flex items-center gap-2.5 text-[22px] font-extrabold tracking-[0.12em] uppercase text-foreground hover:text-primary transition-colors"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/forgex-logo.png"
              alt=""
              width={28}
              height={28}
              className="w-7 h-7 shrink-0"
            />
            <span>FORGEX</span>
          </Link>

          <nav aria-label="Primary" className="hidden md:flex items-center gap-5">
            {navLinks.map((link) => {
              const isActive =
                pathname === link.href ||
                (pathname || '').startsWith(link.href + '/')
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={isActive ? 'page' : undefined}
                  className={`text-sm font-bold transition-colors ${
                    isActive
                      ? 'text-primary underline underline-offset-4 decoration-2'
                      : 'text-foreground hover:text-primary'
                  }`}
                >
                  {link.label}
                </Link>
              )
            })}
          </nav>
        </div>

        <span className="hidden lg:inline text-sm text-foreground">
          Stellar testnet, unaudited
        </span>

        <div className="hidden md:flex items-center gap-3">
          <WalletConnect />
        </div>

        <div className="flex md:hidden items-center gap-2">
          <span className="text-xs text-muted-foreground hidden sm:inline">
            Testnet, unaudited
          </span>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileMenuOpen}
            className="min-w-[48px] min-h-[48px] flex items-center justify-center border-2 border-foreground text-foreground hover:border-primary hover:text-primary transition-colors"
          >
            {mobileMenuOpen ? (
              <svg
                className="w-5 h-5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M6 18L18 6M6 6l12 12"
                />
              </svg>
            ) : (
              <svg
                className="w-5 h-5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M3.75 6.75h16.5M3.75 12h16.5M3.75 17.25h16.5"
                />
              </svg>
            )}
          </button>
        </div>
      </div>

      {mobileMenuOpen && (
        <div className="md:hidden border-t-2 border-foreground bg-background">
          <div className="px-4 py-3 text-xs font-medium text-muted-foreground border-b border-border">
            Stellar testnet, unaudited
          </div>
          <div className="px-4 py-3 space-y-1">
            {navLinks.map((link) => {
              const isActive =
                pathname === link.href ||
                (pathname || '').startsWith(link.href + '/')
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={isActive ? 'page' : undefined}
                  className={`block py-3 text-base font-bold border-b border-border last:border-b-0 ${
                    isActive
                      ? 'text-primary'
                      : 'text-foreground hover:text-primary'
                  }`}
                >
                  {link.label}
                </Link>
              )
            })}
          </div>
          <div className="px-4 py-4 border-t border-border">
            <WalletConnect />
          </div>
        </div>
      )}
    </header>
  )
}
