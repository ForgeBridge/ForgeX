'use client'

import { create } from 'zustand'
import { ForgeXClient } from '@forgex/sdk'
import {
  NETWORKS,
  DEFAULT_NETWORK,
  FACTORY_CONTRACT_ID,
  SCALE,
} from '../lib/constants'
import { getKnownReserveSymbol, UNKNOWN_RESERVE_SYMBOL } from '../lib/reserve'

export interface TokenItem {
  name: string
  symbol: string
  marketCap: string
  price: string
  imageUri?: string
  createdAt: number
  tokenId?: string
  curveId?: string
  description?: string
  reserveXlm?: string
  targetXlm?: string
  graduationProgress?: number
  isGraduated?: boolean
}

export interface TokenStoreState {
  tokens: TokenItem[]
  loading: boolean
  error: string | null
  fetchTokens: () => Promise<void>
  retry: () => Promise<void>
  clearError: () => void
  setTokens: (tokens: TokenItem[]) => void
  setError: (error: string | null) => void
}

export const useTokenStore = create<TokenStoreState>((set, get) => ({
  tokens: [],
  loading: false,
  error: null,
  clearError: () => set({ error: null }),
  setTokens: (tokens: TokenItem[]) => set({ tokens, error: null }),
  setError: (error: string | null) => set({ error }),
  fetchTokens: async () => {
    set({ loading: true, error: null })
    try {
      const factoryContractId = FACTORY_CONTRACT_ID
      if (!factoryContractId) {
        set({ loading: false, tokens: [], error: null })
        return
      }

      const network = DEFAULT_NETWORK
      const rpcUrl = NETWORKS[network]?.rpcUrl || ''
      const forgex = new ForgeXClient({ network, rpcUrl })

      const records = await forgex.factory(factoryContractId).getAllTokens()

      const tokens: TokenItem[] = await Promise.all(
        records.map(async (record) => {
          let price = '0'
          let marketCap = '0'
          let reserveXlm = '0 XLM'
          let targetXlm = '8,000 XLM'
          let graduationProgress = 0
          let isGraduated = false
          if (record.curve_id) {
            try {
              const curve = await forgex
                .bondingCurve(record.curve_id)
                .getCurveInfo()
              price = scaleToXlm(curve.price)
              marketCap = scaleToXlm(curve.market_cap)
              const reserveSymbol =
                getKnownReserveSymbol(curve.reserve_asset) ?? UNKNOWN_RESERVE_SYMBOL
              reserveXlm = `${scaleToXlm(curve.reserve)} ${reserveSymbol}`
              targetXlm = `8,000 ${reserveSymbol}`
              const capNum = Number(curve.cap)
              const soldNum = Number(curve.tokens_sold)
              graduationProgress =
                capNum > 0 ? Math.min(100, (soldNum / capNum) * 100) : 0
              isGraduated = curve.graduated
            } catch {
              // Curve state unavailable; render zeroed values without faking
            }
          }
          return {
            name: record.name,
            symbol: record.symbol,
            marketCap,
            price,
            imageUri: record.image_uri || undefined,
            createdAt: record.created_at,
            tokenId: record.token_id || undefined,
            curveId: record.curve_id || undefined,
            description: record.description || undefined,
            reserveXlm,
            targetXlm,
            graduationProgress,
            isGraduated,
          }
        }),
      )

      set({ loading: false, tokens, error: null })
    } catch (err: unknown) {
      const errorMessage =
        err instanceof Error ? err.message : 'Failed to fetch tokens from contract'
      set({ loading: false, error: errorMessage })
    }
  },
  retry: async () => {
    return get().fetchTokens()
  },
}))

function scaleToXlm(raw: string): string {
  const n = Number(raw) / SCALE
  if (!Number.isFinite(n)) return '0'
  if (n === 0) return '0'
  return n < 1
    ? n.toFixed(7)
    : n.toLocaleString('en-US', { maximumFractionDigits: 4 })
}
