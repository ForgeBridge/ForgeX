'use client'

import { create } from 'zustand'
import { useState, useEffect, useCallback } from 'react'
import { useSoroban } from './useSoroban'
import { SCALE } from '../lib/constants'

export interface CurveData {
  price: string
  reserveBalance: string
  totalSupply: string
  circulatingSupply: string
  graduationThreshold: string
  isGraduated: boolean
  feeRateBps: number
  reserveAsset: string
  admin: string
}

export interface TradeState {
  buyAmount: string
  sellAmount: string
  slippage: number
  estimatedCost: string
  estimatedPayout: string
  refreshCounter: number
  setSlippage: (slippage: number) => void
  setBuyAmount: (buyAmount: string) => void
  setSellAmount: (sellAmount: string) => void
  setEstimatedCost: (estimatedCost: string) => void
  setEstimatedPayout: (estimatedPayout: string) => void
  triggerRefresh: () => void
  resetTradeState: () => void
}

export const useTradeStore = create<TradeState>((set) => ({
  buyAmount: '',
  sellAmount: '',
  slippage: 1,
  estimatedCost: '0',
  estimatedPayout: '0',
  refreshCounter: 0,

  setSlippage: (slippage: number) => set({ slippage }),
  setBuyAmount: (buyAmount: string) => set({ buyAmount }),
  setSellAmount: (sellAmount: string) => set({ sellAmount }),
  setEstimatedCost: (estimatedCost: string) => set({ estimatedCost }),
  setEstimatedPayout: (estimatedPayout: string) => set({ estimatedPayout }),
  triggerRefresh: () =>
    set((state) => ({ refreshCounter: state.refreshCounter + 1 })),
  resetTradeState: () =>
    set({
      buyAmount: '',
      sellAmount: '',
      estimatedCost: '0',
      estimatedPayout: '0',
    }),
}))

export function useBondingCurve(curveContractId?: string) {
  const refreshCounter = useTradeStore((state) => state.refreshCounter)
  const triggerRefresh = useTradeStore((state) => state.triggerRefresh)
  const soroban = useSoroban()

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [data, setData] = useState<CurveData>({
    price: '0',
    reserveBalance: '0',
    totalSupply: '0',
    circulatingSupply: '0',
    graduationThreshold: '8000',
    isGraduated: false,
    feeRateBps: 0,
    reserveAsset: '',
    admin: '',
  })

  const fetchCurveData = useCallback(async () => {
    if (!curveContractId) return
    setLoading(true)
    setError(null)
    try {
      const info = await soroban.bondingCurve(curveContractId).getCurveInfo()
      setData({
        price: (Number(info.price) / SCALE).toFixed(7),
        reserveBalance: (Number(info.reserve) / SCALE).toFixed(4),
        totalSupply: (Number(info.cap) / SCALE).toFixed(0),
        circulatingSupply: (Number(info.tokens_sold) / SCALE).toFixed(2),
        graduationThreshold: '8000',
        isGraduated: info.graduated,
        feeRateBps: Number(info.fee_rate),
        reserveAsset: info.reserve_asset,
        admin: info.admin,
      })
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Failed to fetch bonding curve state',
      )
    } finally {
      setLoading(false)
    }
  }, [curveContractId, soroban])

  useEffect(() => {
    fetchCurveData()
  }, [fetchCurveData, refreshCounter])

  return {
    data,
    loading,
    error,
    refresh: fetchCurveData,
    triggerRefresh,
    refreshCounter,
  }
}
